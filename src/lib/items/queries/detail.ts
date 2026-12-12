import "server-only";
// 一件藏品的详情：连同它的类别、作品、版本、照片、标签、所在的盒和关联。详情页和编辑页用。
// 详情页那一份还带着“它可能就是已经有的哪几样”（见 getItemDetailWithMerge）。只能在服务器端使用。
import { and, count, eq, sql } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { areas, editions, items, media, works, workRelations } from "../../../db/schema.ts";
import { findCategory } from "../../categories/queries.ts";
import { listPhotos } from "../../media/queries.ts";
import { tagsForItem } from "../../tags/queries.ts";
import type { ItemDetail } from "../types.ts";
import { coverEdition, visibleToSpace } from "./sql.ts";
import { findMergeCandidates } from "./merge.ts";

/** 详情页和编辑页要的全部数据。找不到或者不属于这个空间时返回 null。 */
export async function getItemDetail(
  spaceId: string,
  itemId: string,
): Promise<ItemDetail | null> {
  const [item] = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
    .limit(1);
  if (!item) return null;

  const [edition] = item.editionId
    ? await db.select().from(editions).where(eq(editions.id, item.editionId)).limit(1)
    : [];
  const [work] = edition
    ? await db.select().from(works).where(eq(works.id, edition.workId)).limit(1)
    : [];

  // direction 说明找的是“它指向的”还是“指向它的”。必须过滤对方作品对当前空间可见，
  // 防止其他空间把自己的私有作品指向公共目录作品后，标题泄漏到本空间详情页和公开分享页
  const relations = async (direction: "outgoing" | "incoming") => {
    if (!work) return [];
    const own = direction === "outgoing" ? workRelations.fromWorkId : workRelations.toWorkId;
    const other =
      direction === "outgoing" ? workRelations.toWorkId : workRelations.fromWorkId;
    return db
      .select({ type: workRelations.type, workId: works.id, title: works.title })
      .from(workRelations)
      .innerJoin(works, eq(other, works.id))
      .where(and(eq(own, work.id), visibleToSpace(spaceId)));
  };

  const [
    category,
    photos,
    editionCovers,
    workCovers,
    areaPath,
    outgoing,
    incoming,
    useCount,
    itemTagRows,
  ] = await Promise.all([
    findCategory(spaceId, item.category),
    listPhotos(item.id),
    edition
      ? db.select().from(media).where(eq(media.editionId, edition.id)).limit(1)
      : [],
    work
      ? db
          .select()
          .from(media)
          .where(eq(media.editionId, coverEdition(sql`${work.id}`, sql`${work.ownerSpaceId}`)))
          .limit(1)
      : [],
    item.areaId ? loadAreaPath(spaceId, item.areaId) : [],
    relations("outgoing"),
    relations("incoming"),
    edition
      ? db
          .select({ total: count() })
          .from(items)
          .where(and(eq(items.editionId, edition.id), eq(items.spaceId, spaceId)))
      : [],
    tagsForItem(item.id),
  ]);

  return {
    item,
    category,
    // 没有版本的藏品（自由添加的）这两层是空的
    edition: edition ?? null,
    work: work ?? null,
    mergeCandidates: [],
    photos,
    tags: itemTagRows,
    editionCover: editionCovers[0] ?? null,
    workCover: workCovers[0] ?? null,
    area: areaPath.at(-1) ?? null,
    areaPath,
    outgoing,
    incoming,
    editionUseCount: useCount[0]?.total ?? 0,
  };
}

/** 沿父盒子用递归查询往上找出从顶层到所在盒子的完整路径（含当前盒），只读路径上的几行并带防环保护。 */
async function loadAreaPath(
  spaceId: string,
  areaId: string,
): Promise<{ id: string; name: string }[]> {
  const rows = await db.execute<{ id: string; name: string }>(sql`
    with recursive chain as (
      select ${areas.id} as id, ${areas.name} as name, ${areas.parentId} as parent_id,
             0 as depth, array[${areas.id}] as path
      from ${areas}
      where ${areas.id} = ${areaId} and ${areas.spaceId} = ${spaceId}
      union all
      select a.id, a.name, a.parent_id, c.depth + 1, c.path || a.id
      from ${areas} a
      join chain c on a.id = c.parent_id
      where a.space_id = ${spaceId} and not (a.id = any(c.path))
    )
    select id, name from chain order by depth desc
  `);
  return [...rows].map((row) => ({ id: row.id, name: row.name }));
}

/**
 * 详情页用的那一份：再多找一步。挂的是自己录的东西时，它可能就是已经有的哪几样，找出来了页面上一直提示，点了才并（见 merge.ts）。
 * 编辑页用上面那一份就好，省得每次多查几遍。
 */
export async function getItemDetailWithMerge(
  spaceId: string,
  itemId: string,
): Promise<ItemDetail | null> {
  const detail = await getItemDetail(spaceId, itemId);
  if (!detail || detail.work?.ownerSpaceId !== spaceId) return detail;
  return { ...detail, mergeCandidates: await findMergeCandidates(spaceId, detail.work) };
}
