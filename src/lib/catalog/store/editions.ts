// 把一个外部来源的版本写进公共目录（importEdition），归到它的作品下：作品和版本都按外部编号认，
// 之前导过的比一比，变了才写回去；来源把条目改了名字的，版本挪到该在的那个作品下。
// 一个游戏在各个平台、各个地区的版本就是这么导进来的，见 ../launchbox/editions.ts。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { and, eq, or } from "drizzle-orm";
import { editions, externalIds, workRelations, works } from "../../../db/schema.ts";
import type { Database, Tx } from "../../../db/types.ts";
import type { Attributes } from "../../templates/validation.ts";
import { ensureCoverSoftly } from "./covers.ts";
import { sameData } from "./lookup.ts";
import { retitleItems } from "./shared.ts";
import type { ImportOptions, ImportOutcome } from "./types.ts";
import type { BuiltInTemplateId } from "../../templates/built-in.ts";

/** 准备写进公共目录的一个版本，连同它属于的作品。 */
export interface CatalogEditionInput {
  source: string;
  externalId: string;
  attributes: Attributes;
  coverUrl: string | null;
  raw: Record<string, unknown>;
  // 这个版本属于的作品，在同一个来源里的编号。目录里还没有这个作品时就新建
  workExternalId: string;
  work: {
    // 作品按哪个自带的模板记
    templateId: BuiltInTemplateId;
    title: string;
    attributes: Attributes;
    popularity: number | null;
    raw: Record<string, unknown>;
  };
}

/**
 * 把一个外部来源的版本写进公共目录，归到它的作品下。
 * 作品按 workExternalId 认，版本按 externalId 认。之前导过的，资料和库里的一模一样就不动，变了才写回去；
 * 封面也是：来源上还是原来那张就不动，换了图才重新下载（新的没下到就留着原来的）。封面只挂在版本上。
 * 来源把条目改了名字的：版本挪到该在的那个作品下，作品的标题跟着来源改，指着这些版本的藏品的标题一起换（见 retitleItems）。
 * 一个游戏在各个平台、各个地区的版本就是这么导进来的，见 src/lib/catalog/launchbox/editions.ts。
 * 作品的中文名和别名不归来源管：来源的数据里没有它，这里新建时不写、更新时不碰（见 catalog:aliases --apply）。
 * 只写目录自己的东西：各空间自己录的和目录里同一样东西的，不在这里并，由人在藏品的详情页上确认（见 src/lib/items/queries/merge.ts）。
 * 入了库就不删：只写、只改。
 */
export async function importEdition(
  db: Database,
  input: CatalogEditionInput,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const { workId, editionId, created, changed, moved } = await db.transaction(async (tx) => {
    const work = await upsertWork(tx, input);
    // 版本：规矩同上
    const edition = await upsertEdition(tx, input, work.workId, work.changed);
    return { workId: work.workId, ...edition };
  });

  // 没弄成也不算这一条出错（见 ensureCoverSoftly）：资料已经写进去了，封面留着以后补。
  // 排头那个版本的图没下到时，界面上给这个作品显示的图取它别的有封面的版本，不用另外补
  const cover = await ensureCoverSoftly(db, editionId, input.coverUrl, options);
  return {
    workId,
    editionId,
    coverMediaId: cover.coverMediaId,
    coverAdded: cover.coverAdded,
    replacedCover: cover.replacedCover,
    coverFailed: cover.coverFailed,
    created,
    changed: created || changed || cover.coverAdded,
    moved,
  };
}

/** 写进去的作品：它的编号，和资料是不是变了（变了的话名下藏品的标题已经跟着换过）。 */
interface WrittenWork {
  workId: string;
  changed: boolean;
}

/** 写进去的版本：它的编号、这次新建了没有、有没有东西变了、挪没挪。 */
interface WrittenEdition {
  editionId: string;
  created: boolean;
  changed: boolean;
  moved: boolean;
}

/** 作品：导过就和手里的比一比，不一样才写；没导过就新建。 */
async function upsertWork(tx: Tx, input: CatalogEditionInput): Promise<WrittenWork> {
  const [known] = await tx
    .select({ id: externalIds.id, workId: externalIds.workId, raw: externalIds.raw })
    .from(externalIds)
    .where(
      and(
        eq(externalIds.source, input.source),
        eq(externalIds.externalId, input.workExternalId),
      ),
    )
    .limit(1);
  if (!known?.workId) {
    const [work] = await tx
      .insert(works)
      .values({
        title: input.work.title,
        templateId: input.work.templateId,
        attributes: input.work.attributes,
        popularity: input.work.popularity,
      })
      .returning({ id: works.id });
    await tx
      .insert(externalIds)
      .values({
        source: input.source,
        externalId: input.workExternalId,
        workId: work.id,
        raw: input.work.raw,
      })
      .onConflictDoNothing();
    return { workId: work.id, changed: true };
  }

  const workId = known.workId;
  const [work] = await tx
    .select({
      title: works.title,
      attributes: works.attributes,
      popularity: works.popularity,
    })
    .from(works)
    .where(eq(works.id, workId))
    .limit(1);
  const changed =
    !work ||
    work.title !== input.work.title ||
    work.popularity !== input.work.popularity ||
    !sameData(work.attributes, input.work.attributes) ||
    !sameData(known.raw ?? {}, input.work.raw);
  if (changed) {
    await tx
      .update(works)
      .set({
        title: input.work.title,
        attributes: input.work.attributes,
        popularity: input.work.popularity,
      })
      .where(eq(works.id, workId));
    await tx
      .update(externalIds)
      .set({ raw: input.work.raw, fetchedAt: new Date() })
      .where(eq(externalIds.id, known.id));
  }
  // 作品改了名（多半是来源改了条目的名字，或者各平台的拼法里写得最多的换了）：名下藏品的标题跟着换
  if (changed) await retitleItems(tx, workId, input.work.title);
  return { workId, changed };
}

/** 版本：规矩同上。workChanged 是作品那边的结论，合在一起算这一条有没有变。 */
async function upsertEdition(
  tx: Tx,
  input: CatalogEditionInput,
  workId: string,
  workChanged: boolean,
): Promise<WrittenEdition> {
  const [existing] = await tx
    .select({
      id: externalIds.id,
      editionId: externalIds.editionId,
      raw: externalIds.raw,
      attributes: editions.attributes,
      workId: editions.workId,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(
      and(
        eq(externalIds.source, input.source),
        eq(externalIds.externalId, input.externalId),
      ),
    )
    .limit(1);
  if (existing?.editionId) {
    // 来源把这个条目归到了另一个作品下（多半是改了名字）：挪过去。藏品指着的是版本，跟着走，标题也换成新作品的
    const moved = existing.workId !== workId;
    if (moved) {
      await tx
        .update(editions)
        .set({ workId })
        .where(eq(editions.id, existing.editionId));
      await carryOverNames(tx, existing.workId, workId);
      await carryOverRelations(tx, existing.workId, workId);
      await retitleItems(tx, workId, input.work.title);
    }
    const same =
      sameData(existing.attributes, input.attributes) && sameData(existing.raw ?? {}, input.raw);
    if (!same) {
      await tx
        .update(editions)
        .set({ attributes: input.attributes })
        .where(eq(editions.id, existing.editionId));
      await tx
        .update(externalIds)
        .set({ raw: input.raw, fetchedAt: new Date() })
        .where(eq(externalIds.id, existing.id));
    }
    return {
      editionId: existing.editionId,
      created: false,
      changed: workChanged || !same || moved,
      moved,
    };
  }

  const [edition] = await tx
    .insert(editions)
    .values({ workId, attributes: input.attributes })
    .returning({ id: editions.id });
  await tx
    .insert(externalIds)
    .values({
      source: input.source,
      externalId: input.externalId,
      editionId: edition.id,
      raw: input.raw,
    })
    .onConflictDoNothing();
  return { editionId: edition.id, created: true, changed: true, moved: false };
}

/**
 * 版本挪到了另一个作品下之后，把旧作品的中文名、别名连同核对的那一笔也挪过去（见 importEdition）。
 * 只在新作品还没核对过时挪：它自己核对过了，名字就是它自己的，不覆盖。旧作品有中文名、有别名的就带过去，没有的话新作品自己的留着。
 * 旧作品腾空了要删掉（见 removeEmptyWorks），不挪的话这些就跟着丢了：它们不在来源的数据里，同步补不回来。
 */
async function carryOverNames(tx: Tx, fromWorkId: string, toWorkId: string): Promise<void> {
  const columns = {
    chineseName: works.chineseName,
    aliases: works.aliases,
    checkedAt: works.aliasesCheckedAt,
  };
  const [from] = await tx.select(columns).from(works).where(eq(works.id, fromWorkId)).limit(1);
  const [to] = await tx.select(columns).from(works).where(eq(works.id, toWorkId)).limit(1);
  if (!from || !to || to.checkedAt !== null) return;
  // 旧作品中文名、别名都没有，也没核对过：没什么可挪的
  if (from.chineseName === null && from.aliases.length === 0 && from.checkedAt === null) return;
  await tx
    .update(works)
    .set({
      chineseName: from.chineseName ?? to.chineseName,
      aliases: from.aliases.length > 0 ? from.aliases : to.aliases,
      aliasesCheckedAt: from.checkedAt ?? new Date(),
    })
    .where(eq(works.id, toWorkId));
}

/**
 * 版本挪走后，把指向旧作品（或出自旧作品）的关联也迁到新作品上，
 * 免得同步末尾 removeEmptyWorks 删掉腾空的旧作品时把用户手动建的关联级联删掉。
 */
async function carryOverRelations(tx: Tx, fromWorkId: string, toWorkId: string): Promise<void> {
  const pointing = or(
    eq(workRelations.fromWorkId, fromWorkId),
    eq(workRelations.toWorkId, fromWorkId),
  );
  const rows = await tx.select().from(workRelations).where(pointing);
  if (rows.length === 0) return;
  await tx.delete(workRelations).where(pointing);
  const carried = rows.flatMap(({ fromWorkId: from, toWorkId: to, type }) => {
    const nextFrom = from === fromWorkId ? toWorkId : from;
    const nextTo = to === fromWorkId ? toWorkId : to;
    return nextFrom === nextTo ? [] : [{ fromWorkId: nextFrom, toWorkId: nextTo, type }];
  });
  if (carried.length > 0) {
    await tx.insert(workRelations).values(carried).onConflictDoNothing();
  }
}
