import "server-only";
// 保存的最后一步：在一个事务里把作品、版本、藏品写进库，提交之后再动图片文件和标签。只能在服务器端使用。
import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import type { Tx } from "../../../db/types.ts";
import { editions, items, works, workRelations } from "../../../db/schema.ts";
import { attachPhotos, deleteMediaFiles, setEditionCover } from "../../media/mutations.ts";
import type { MediaFileKeys } from "../../media/types.ts";
import { pruneUnusedTags, setItemTags } from "../../tags/mutations.ts";
import { dropOrphanEdition } from "../mutations.ts";
import { newEditionOf, ownEditionOf, type SaveResult, type Saving } from "./context.ts";

export async function write(saving: Saving): Promise<SaveResult> {
  const { spaceId, payload, target, current } = saving;
  const itemId = current?.itemId ?? randomUUID();
  // 事务提交之后要删掉的图片文件：换走的自己填的版本带着封面
  const doomed: MediaFileKeys[] = [];

  await db.transaction(async (tx) => {
    if (saving.handlesWork) {
      await writeWork(tx, saving, itemId);
    } else if (saving.workId && saving.fillIn) {
      // 归到了自己录的已有作品下：标题不变，基本信息以原有的为准，只把空着的补上（见 findSameThing）
      await tx.update(works).set({ attributes: saving.fillIn }).where(eq(works.id, saving.workId));
      // 新填的关联只往上加，原来有的不动
      if (saving.relations?.length) {
        await tx
          .insert(workRelations)
          .values(
            saving.relations.map((relation) => ({
              fromWorkId: saving.workId!,
              toWorkId: relation.toWorkId,
              type: relation.type,
            })),
          )
          .onConflictDoNothing();
      }
    }

    if (newEditionOf(saving)) {
      const [created] = await tx
        .insert(editions)
        .values({ workId: saving.workId!, ownerSpaceId: spaceId, attributes: saving.editionAttributes })
        .returning({ id: editions.id });
      saving.editionId = created.id;
    } else if (ownEditionOf(saving)) {
      await tx
        .update(editions)
        .set({ attributes: saving.editionAttributes })
        .where(eq(editions.id, saving.editionId!));
    }

    // 每个模板都有的默认字段：名称、两个日期、备注，都记在藏品自己身上
    const common = {
      title: saving.title,
      acquiredAt: payload.acquiredAt ?? null,
      lostAt: payload.lostAt ?? null,
      notes: payload.notes ?? null,
      areaId: saving.areaId,
    };
    const attributes = saving.itemAttributes;
    if (current) {
      await tx
        .update(items)
        .set({ ...common, category: target.id, editionId: saving.editionId, attributes })
        .where(eq(items.id, current.itemId));
    } else {
      await tx.insert(items).values({
        id: itemId,
        spaceId,
        category: target.id,
        editionId: saving.editionId,
        attributes,
        ...common,
      });
    }

    await dropReplaced(tx, saving, doomed);

    if (saving.tagNames) await setItemTags(tx, spaceId, itemId, saving.tagNames);

    // 新放进一个盒子，或者换了一个：排到那个盒子的最后。盒子没变的话位置不动。
    // SET 的左边不能带表名，所以直接写列名。
    if (saving.areaId && saving.areaId !== current?.areaId) {
      await tx.execute(sql`update ${items}
        set ${sql.identifier(items.position.name)} = (
          select coalesce(max(${items.position}), -1) + 1 from ${items}
          where ${items.areaId} = ${saving.areaId} and ${items.id} <> ${itemId}
        )
        where ${items.id} = ${itemId}`);
    }
  });

  // 图片要读写磁盘，放在事务提交之后
  await attachPhotos(itemId, saving.photos);
  if (saving.format === "digital" && saving.editionId && saving.coverMediaId !== undefined) {
    await setEditionCover(saving.editionId, saving.coverMediaId);
  }
  if (doomed.length > 0) await deleteMediaFiles(doomed);
  // 标签没有了藏品在用就删掉
  if (saving.tagNames) await pruneUnusedTags(spaceId);

  return { ok: true, id: itemId, note: saving.note };
}

/**
 * 写作品这一层：新建一个，或者按提交的内容改自己录的那个（目录里的作品不动，handlesWork 是 false 时不会进这里）。
 * 让这个作品指向别人的关系和提交的清单一致；没带清单来就不动。
 */
async function writeWork(tx: Tx, saving: Saving, itemId: string) {
  const { spaceId, template } = saving;
  if (saving.workId) {
    await tx
      .update(works)
      .set({ title: saving.title, attributes: saving.workAttributes })
      .where(eq(works.id, saving.workId));
    // 同一个作品下的其他藏品，标题跟着改
    const sameWork = tx
      .select({ id: editions.id })
      .from(editions)
      .where(eq(editions.workId, saving.workId));
    await tx
      .update(items)
      .set({ title: saving.title })
      .where(and(inArray(items.editionId, sameWork), ne(items.id, itemId)));
  } else {
    const [created] = await tx
      .insert(works)
      .values({
        ownerSpaceId: spaceId,
        title: saving.title,
        // 作品认的是模板，这样“画册”里新建的书在“书籍”里也搜得到
        templateId: template.id,
        attributes: saving.workAttributes,
      })
      .returning({ id: works.id });
    saving.workId = created.id;
  }

  if (saving.relations) {
    await tx.delete(workRelations).where(eq(workRelations.fromWorkId, saving.workId!));
    if (saving.relations.length > 0) {
      await tx.insert(workRelations).values(
        saving.relations.map((relation) => ({
          fromWorkId: saving.workId!,
          toWorkId: relation.toWorkId,
          type: relation.type,
        })),
      );
    }
  }
}

/**
 * 修改时换到了别的版本上：原来的版本是自己填的、现在没有藏品在用了，一并删掉，它挂着的作品也是（见 dropOrphanEdition）。
 * 目录里的版本和作品不归这个空间，留着给别人引用。
 */
async function dropReplaced(tx: Tx, saving: Saving, doomed: MediaFileKeys[]) {
  const previous = saving.current?.editionId ?? null;
  if (!previous || previous === saving.editionId) return;
  // 归不归这个空间由 dropOrphanEdition 对着库再认一遍，公共目录里的版本它不动
  await dropOrphanEdition(tx, saving.spaceId, previous, doomed, saving.workId);
}
