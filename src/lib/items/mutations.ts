import "server-only";
// 藏品的改动：删除一件藏品，连带没人再用的版本、作品；把自己录的一样东西并到已经有的那样东西下。
// 保存是一个分成几步的流程，写库在 save/write.ts。只能在服务器端使用。
import { and, count, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import type { Tx } from "../../db/types.ts";
import { editions, items, media, works, workRelations, type Work } from "../../db/schema.ts";
import { deleteMediaFiles } from "../media/mutations.ts";
import type { MediaFileKeys } from "../media/types.ts";
import { pruneUnusedTags } from "../tags/mutations.ts";
import { TemplateSet } from "../templates/model.ts";
import { listTemplates } from "../templates/queries.ts";
import type { TemplateDef } from "../templates/definition.ts";
import { fillBlanks, sameRelease } from "../works/same-thing.ts";
import { findMergeCandidates } from "./queries/merge.ts";

/**
 * 删除藏品。它的版本没有别的藏品在用、作品也没有别的版本时，一并删掉（见 dropOrphanEdition）。
 * 图片在数据库里是级联删除的，文件要等事务提交之后再删。
 */
export async function deleteItem(spaceId: string, itemId: string): Promise<void> {
  const doomed: MediaFileKeys[] = [];
  await db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
      .limit(1);
    if (!item) throw new Error("要删除的藏品不存在");

    doomed.push(...(await tx.select().from(media).where(eq(media.itemId, item.id))));
    await tx.delete(items).where(eq(items.id, item.id));

    if (item.editionId) await dropOrphanEdition(tx, spaceId, item.editionId, doomed);
  });

  await deleteMediaFiles(doomed);
  // 标签跟着藏品一起没了，没有别的藏品在用的就删掉
  await pruneUnusedTags(spaceId);
}

/**
 * 一个版本已经没有藏品在用了：删掉它；它挂着的作品归这个空间、也没有别的版本了，一并删掉。
 * 删藏品（deleteItem）和修改时换到别的版本上（save/write.ts 的 dropReplaced）都靠它。
 * 只回收归这个空间的版本：公共目录里的版本和作品不归这个空间，留着给别人引用。
 * 版本挂着的图片只记进 doomed，文件等事务提交之后再删（见 media/mutations.ts 的 deleteMediaFiles）。
 * keepWorkId 是这次保存还挂着的作品，它不删：换到同一个作品下的别的版本上时。
 */
export async function dropOrphanEdition(
  tx: Tx,
  spaceId: string,
  editionId: string,
  doomed: MediaFileKeys[],
  keepWorkId?: string | null,
): Promise<void> {
  const [using] = await tx
    .select({ total: count() })
    .from(items)
    .where(eq(items.editionId, editionId));
  if ((using?.total ?? 0) > 0) return;

  // 只回收归这个空间的版本。公共目录里的版本不能删，它挂着的作品也不动
  const [edition] = await tx
    .select({ workId: editions.workId })
    .from(editions)
    .where(and(eq(editions.id, editionId), eq(editions.ownerSpaceId, spaceId)))
    .limit(1);
  if (!edition) return;

  doomed.push(...(await tx.select().from(media).where(eq(media.editionId, editionId))));
  await tx.delete(editions).where(eq(editions.id, editionId));

  if (edition.workId === keepWorkId) return;
  // 作品归这个空间、而且已经没有版本了才删。作品之间的关系会跟着作品一起级联删除。
  const [left] = await tx
    .select({ total: count() })
    .from(editions)
    .where(eq(editions.workId, edition.workId));
  if ((left?.total ?? 0) === 0) {
    await tx
      .delete(works)
      .where(and(eq(works.id, edition.workId), eq(works.ownerSpaceId, spaceId)));
  }
}

export type MergeResult =
  | { ok: true; title: string; items: number }
  | { ok: false; error: string };

/**
 * 把自己录的一样东西并到已经有的那样东西下：详情页上的提示里点了“并过去”。
 * 只能并到找出来的那几样里的一样（见 queries/merge.ts 的 findMergeCandidates），别的东西哪怕把编号报上来也不并。
 * 这样东西名下的藏品都跟着走：
 * - 版本对得上已有的某一个的（见 sameRelease），藏品换成挂在它上面，自己填的那个删掉；
 * - 对不上、或者分不清的，只改挂到那样东西下，还是自己填的版本；
 * - 藏品的标题换成那样东西的名字；关联挪过去；并空了的自己录的东西删掉；
 * - 并到自己录的东西下时，它上面空着的基本信息用这边的补上。目录里的不动。
 * 换成已有版本的自己填的版本带着封面：图片记录级联删除，文件等事务提交之后再删。
 */
export async function mergeOwnThing(
  spaceId: string,
  ownWorkId: string,
  targetWorkId: string,
): Promise<MergeResult> {
  const [own] = await db
    .select()
    .from(works)
    .where(and(eq(works.id, ownWorkId), eq(works.ownerSpaceId, spaceId)))
    .limit(1);
  if (!own) return { ok: false, error: "这样东西不是自己录的，用不着并" };
  const target = (await findMergeCandidates(spaceId, own)).find(
    (candidate) => candidate.workId === targetWorkId,
  );
  if (!target) return { ok: false, error: "这两样不是同一样东西，并不过去" };

  // 只在并到自己录的东西下时补基本信息，要用到它的模板
  const template =
    target.source === "own"
      ? new TemplateSet(await listTemplates(spaceId)).def(own.templateId)
      : undefined;
  const doomed: MediaFileKeys[] = [];
  const moved = await db.transaction(async (tx) => {
    const [into] = await tx
      .select({ title: works.title, attributes: works.attributes })
      .from(works)
      .where(
        and(
          eq(works.id, targetWorkId),
          or(isNull(works.ownerSpaceId), eq(works.ownerSpaceId, spaceId)),
        ),
      )
      .limit(1);
    // 上面刚认过亲，它一定在；万一这会儿没了就什么都不动
    if (!into) return 0;
    return moveWork(tx, spaceId, own, targetWorkId, into, template, doomed);
  });
  await deleteMediaFiles(doomed);
  return { ok: true, title: target.title, items: moved };
}

/** 并过去的那几步，规矩见 mergeOwnThing。交回换成了已有版本的藏品有几件。 */
async function moveWork(
  tx: Tx,
  spaceId: string,
  own: Work,
  targetId: string,
  into: { title: string; attributes: Record<string, unknown> },
  // 并到自己录的东西下时是它的模板，并到目录里的时是 undefined
  template: TemplateDef | undefined,
  doomed: MediaFileKeys[],
): Promise<number> {
  // 已有的那样东西名下的版本：目录里的，加上这个空间自己填在它名下的
  const existing = await tx
    .select({ id: editions.id, attributes: editions.attributes })
    .from(editions)
    .where(
      and(
        eq(editions.workId, targetId),
        or(isNull(editions.ownerSpaceId), eq(editions.ownerSpaceId, spaceId)),
      ),
    );
  const mine = await tx
    .select({ id: editions.id, attributes: editions.attributes })
    .from(editions)
    .where(eq(editions.workId, own.id));

  let moved = 0;
  for (const edition of mine) {
    const matches = existing.filter((candidate) =>
      sameRelease(edition.attributes ?? {}, candidate.attributes ?? {}),
    );
    // 对不上，或者分不清是哪一个：留着，只改挂到那样东西下
    if (matches.length !== 1) {
      await tx.update(editions).set({ workId: targetId }).where(eq(editions.id, edition.id));
      continue;
    }
    // 恰好对得上一个：藏品改成指向它，自己填的那个删掉，它带着的封面也删
    const [using] = await tx
      .select({ total: count() })
      .from(items)
      .where(eq(items.editionId, edition.id));
    await tx.update(items).set({ editionId: matches[0].id }).where(eq(items.editionId, edition.id));
    moved += using?.total ?? 0;
    doomed.push(
      ...(await tx
        .select({
          id: media.id,
          originalKey: media.originalKey,
          mediumKey: media.mediumKey,
          thumbKey: media.thumbKey,
        })
        .from(media)
        .where(eq(media.editionId, edition.id))),
    );
    await tx.delete(editions).where(eq(editions.id, edition.id));
  }

  // 关联挪过去：它指向别人的、别人指向它的。那样东西已经有同样一条的不记，指向自己的丢掉
  const pointing = or(eq(workRelations.fromWorkId, own.id), eq(workRelations.toWorkId, own.id));
  const relations = await tx.select().from(workRelations).where(pointing);
  if (relations.length > 0) {
    await tx.delete(workRelations).where(pointing);
    const carried = relations.flatMap(({ fromWorkId, toWorkId, type }) =>
      fromWorkId === own.id && toWorkId === own.id
        ? []
        : [
            {
              fromWorkId: fromWorkId === own.id ? targetId : fromWorkId,
              toWorkId: toWorkId === own.id ? targetId : toWorkId,
              type,
            },
          ],
    );
    if (carried.length > 0) await tx.insert(workRelations).values(carried).onConflictDoNothing();
  }

  // 并到自己录的东西下时，它上面空着的基本信息用这边的补上
  if (template) {
    const filled = fillBlanks(template, into.attributes ?? {}, own.attributes ?? {});
    await tx.update(works).set({ attributes: filled }).where(eq(works.id, targetId));
  }

  // 并空了的自己录的东西删掉。藏品指着的是版本，不受影响
  await tx.delete(works).where(eq(works.id, own.id));

  // 藏品的标题换成那样东西的名字：藏品的展示标题始终是那样东西的名字。
  // 目录那边来源改名时做的是同一件事（见 catalog/store/shared.ts 的 retitleItems），那边目录的脚本用，这里进不去
  await tx.execute(
    sql`update items set title = ${into.title}
        where title <> ${into.title}
          and edition_id in (select id from editions where work_id = ${targetId})`,
  );
  return moved;
}
