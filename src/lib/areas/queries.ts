import "server-only";
// 盒子的查询：首页上的盒子卡片、一个盒子里的全部藏品、没放进任何盒子的藏品。只能在服务器端使用。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上一律叫盒子。改动在 mutations.ts。
import { and, asc, count, desc, eq, inArray, isNull, lt, sql, type SQL } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { areas, editions, items, works, type Area } from "../../db/schema.ts";
import { TemplateSet } from "../templates/model.ts";
import { listTemplates } from "../templates/queries.ts";
import type { ItemCard, SortKey } from "../items/types.ts";
import { BOX_ID } from "./links.ts";
import { isAreaSort, type AreaSort } from "./order.ts";
import { cardColumns, sortItems, toCard, type CardRow } from "../items/queries/cards.ts";

export type AreaOption = Pick<Area, "id" | "name" | "sort">;

/** 盒子的清单，按在首页上的先后顺序。 */
export async function listAreas(spaceId: string): Promise<AreaOption[]> {
  return db
    .select({ id: areas.id, name: areas.name, sort: areas.sort })
    .from(areas)
    .where(eq(areas.spaceId, spaceId))
    .orderBy(asc(areas.sortOrder), asc(areas.name));
}

// 首页的盒子卡片上，每个盒子露出排在最前面的几件
export const BOX_PREVIEW_COUNT = 3;

/** 首页上的一张盒子卡片要的：名字、件数，和露出来的那几件。 */
export interface BoxSummary {
  id: string;
  name: string;
  sort: AreaSort;
  count: number;
  preview: ItemCard[];
}

export interface BoxesOverview {
  boxes: BoxSummary[];
  // 还没放进任何盒子的藏品：几件，和露出来的那几件
  unassigned: { count: number; preview: ItemCard[] };
  total: number;
}

/** 一个盒子和它里面全部的卡片。 */
export interface BoxView {
  id: string;
  name: string;
  sort: AreaSort;
  items: ItemCard[];
}

type PlacedRow = CardRow & { areaId: string | null };

// 卡片要带上版本和作品的信息，所以查询都要连上这两张表
const cardQuery = () =>
  db
    .select({ ...cardColumns, areaId: items.areaId })
    .from(items)
    .leftJoin(editions, eq(items.editionId, editions.id))
    .leftJoin(works, eq(editions.workId, works.id));

// 库里记的排序方式认不出来时（比如以后改了取值），当手动排列
const sortOf = (area: AreaOption): AreaSort => (isAreaSort(area.sort) ? area.sort : "manual");

/** 盒子里的卡片按什么排：手动排列的按拖出来的位置，其余的和搜索结果用同一套排序。 */
const orderOf = (sort: AreaSort): SQL[] =>
  sort === "manual" ? [asc(items.position), desc(items.createdAt)] : sortItems(sort);

/**
 * 这几个盒子里各自排在最前面的几件。
 * 先给每个盒子里的藏品各编一遍号（窗口函数），只留前几个，所以盒子再大也只读那几行出来。
 */
async function previewsIn(
  spaceId: string,
  ids: string[],
  order: SQL[],
): Promise<PlacedRow[]> {
  if (ids.length === 0) return [];
  const ranked = db
    .select({
      id: items.id,
      rank: sql<number>`row_number() over (partition by ${items.areaId} order by ${sql.join(order, sql`, `)})`.as(
        "rank",
      ),
    })
    .from(items)
    .where(and(eq(items.spaceId, spaceId), inArray(items.areaId, ids)))
    .as("ranked");

  return db
    .select({ ...cardColumns, areaId: items.areaId })
    .from(items)
    .leftJoin(editions, eq(items.editionId, editions.id))
    .leftJoin(works, eq(editions.workId, works.id))
    .innerJoin(ranked, eq(ranked.id, items.id))
    .where(lt(ranked.rank, BOX_PREVIEW_COUNT + 1))
    .orderBy(asc(items.areaId), asc(ranked.rank));
}

/**
 * 首页要的全部数据：每个盒子的件数和露出来的那几件，还有没放进任何盒子的藏品。
 * 盒子里的卡片按盒子自己定的方式排。首页上只露出几件，所以不把所有的卡片都读出来；
 * 点开一个盒子时再用 getBox 读那个盒子的。
 */
export async function listBoxesOverview(
  spaceId: string,
  sort: SortKey,
): Promise<BoxesOverview> {
  const areaRows = await listAreas(spaceId);
  // 卡片上的角标和副标题要按模板算
  const templates = new TemplateSet(await listTemplates(spaceId));

  // 同一种排序的盒子一次查出来
  const manualIds = areaRows.flatMap((area) => (sortOf(area) === "manual" ? [area.id] : []));
  const bySort = (["recent", "acquired", "title"] as const).map((key) => ({
    key,
    ids: areaRows.flatMap((area) => (sortOf(area) === key ? [area.id] : [])),
  }));

  const [countRows, previewGroups, unassignedRows] = await Promise.all([
    db
      .select({ areaId: items.areaId, total: count() })
      .from(items)
      .where(eq(items.spaceId, spaceId))
      .groupBy(items.areaId),
    Promise.all([
      previewsIn(spaceId, manualIds, orderOf("manual")),
      ...bySort.map(({ key, ids }) => previewsIn(spaceId, ids, orderOf(key))),
    ]),
    // 未装盒的跟着顶上“排序”走
    cardQuery()
      .where(and(eq(items.spaceId, spaceId), isNull(items.areaId)))
      .orderBy(...sortItems(sort))
      .limit(BOX_PREVIEW_COUNT),
  ]);

  const previews = new Map<string, ItemCard[]>(areaRows.map((area) => [area.id, []]));
  for (const row of previewGroups.flat()) {
    const list = row.areaId ? previews.get(row.areaId) : undefined;
    list?.push(toCard(row, templates));
  }
  const totals = new Map<string | null, number>(countRows.map((row) => [row.areaId, row.total]));

  const boxes = areaRows.map((area) => ({
    id: area.id,
    name: area.name,
    sort: sortOf(area),
    count: totals.get(area.id) ?? 0,
    preview: previews.get(area.id) ?? [],
  }));
  const unassigned = {
    count: totals.get(null) ?? 0,
    preview: unassignedRows.map((row) => toCard(row, templates)),
  };

  return {
    boxes,
    unassigned,
    total: boxes.reduce((sum, box) => sum + box.count, 0) + unassigned.count,
  };
}

/**
 * 一个盒子和它里面全部的卡片，按盒子自己定的方式排。
 * 找不到或者不属于这个空间时返回 null。
 */
export async function getBox(spaceId: string, boxId: string): Promise<BoxView | null> {
  const [box] = await db
    .select({ id: areas.id, name: areas.name, sort: areas.sort })
    .from(areas)
    .where(and(eq(areas.id, boxId), eq(areas.spaceId, spaceId)))
    .limit(1);
  if (!box) return null;

  const sort = sortOf(box);
  const [rows, templates] = await Promise.all([
    cardQuery()
      .where(and(eq(items.spaceId, spaceId), eq(items.areaId, boxId)))
      .orderBy(...orderOf(sort)),
    listTemplates(spaceId),
  ]);
  const set = new TemplateSet(templates);

  return {
    id: box.id,
    name: box.name,
    sort,
    items: rows.map((row) => toCard(row, set)),
  };
}

/** 还没放进任何盒子的藏品，按顶上“排序”选的方式排。它没有自己的顺序。 */
export async function getUnassigned(spaceId: string, sort: SortKey): Promise<ItemCard[]> {
  const [rows, templates] = await Promise.all([
    cardQuery()
      .where(and(eq(items.spaceId, spaceId), isNull(items.areaId)))
      .orderBy(...sortItems(sort)),
    listTemplates(spaceId),
  ]);
  const set = new TemplateSet(templates);
  return rows.map((row) => toCard(row, set));
}

/**
 * 录入的两个页面（添加页、表单）网址上带着的盒子：要是个编号的样子，而且是这个空间里的盒子才认。
 * 认不出时返回 null，调用方让用户回首页去挑一个盒子。
 */
export async function requireEntryBox(
  spaceId: string,
  value: string | string[] | undefined,
): Promise<AreaOption | null> {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !BOX_ID.test(id)) return null;
  return (await listAreas(spaceId)).find((area) => area.id === id) ?? null;
}
