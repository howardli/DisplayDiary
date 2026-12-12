import "server-only";
// 盒子的查询：首页上的盒子卡片、一个盒子里的全部藏品、没放进任何盒子的藏品。只能在服务器端使用。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上一律叫盒子。改动在 mutations.ts。
import { and, asc, count, desc, eq, inArray, isNull, lt, sql, type SQL } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { spaces } from "../../db/base.ts";
import { areas, items, type Area } from "../../db/schema.ts";
import type { DbExecutor } from "../../db/types.ts";
import { byTitle } from "../../db/helpers.ts";
import { firstParam } from "../core/url.ts";
import { TemplateSet } from "../templates/model.ts";
import { listTemplates } from "../templates/queries.ts";
import { SORT_KEYS, type ItemCard, type SortKey } from "../items/types.ts";
import { BOX_ID } from "./links.ts";
import { isAreaSort, isBoxSort, type AreaSort, type BoxSort } from "./order.ts";
import { toCard, type CardRow } from "../items/card-view.ts";
import { cardQuery, sortItems } from "../items/queries/cards.ts";

type AreaOption = Pick<Area, "id" | "name" | "sort">;

/**
 * 这个空间定的首页盒子按什么排（记在 spaces.box_sort，见 src/lib/areas/order.ts）。
 * 库里记的值认不出来时（比如以后改了取值）当手动排列。
 */
export async function boxSortOf(
  executor: DbExecutor,
  spaceId: string,
): Promise<BoxSort> {
  const [row] = await executor
    .select({ boxSort: spaces.boxSort })
    .from(spaces)
    .where(eq(spaces.id, spaceId))
    .limit(1);
  return row && isBoxSort(row.boxSort) ? row.boxSort : "manual";
}

/**
 * 盒子的先后：手动排列的按排出来的先后；自动排的按最近新建，或者名称（和藏品用的是同一条拼音规则）。
 * 每一种最后都再按顺序号、名字排一遍：排成一样的时候先后也是固定的。看到的是哪一个顺序，
 * 挪动时记下来的就是那一个（见 mutations.ts 的 freezeBoxOrder）。
 */
export const boxOrderOf = (sort: BoxSort): SQL[] => {
  if (sort === "title") return [byTitle(areas.name), asc(areas.sortOrder), asc(areas.name)];
  if (sort === "recent") return [desc(areas.createdAt), asc(areas.sortOrder), asc(areas.name)];
  return [asc(areas.sortOrder), asc(areas.name)];
};

const areasIn = (spaceId: string, sort: BoxSort) =>
  db
    .select({ id: areas.id, name: areas.name, sort: areas.sort })
    .from(areas)
    .where(eq(areas.spaceId, spaceId))
    .orderBy(...boxOrderOf(sort));

/** 盒子的清单，按首页上的先后：这个空间定了按什么排就按那个排（见 src/lib/areas/order.ts 的 BOX_SORTS）。 */
export async function listAreas(spaceId: string): Promise<AreaOption[]> {
  return areasIn(spaceId, await boxSortOf(db, spaceId));
}

// 首页的盒子卡片上，每个盒子露出排在最前面的几件
const BOX_PREVIEW_COUNT = 3;

/** 首页上的一张盒子卡片要的：名字、件数，和露出来的那几件。 */
interface BoxSummary {
  id: string;
  name: string;
  sort: AreaSort;
  count: number;
  preview: ItemCard[];
}

interface BoxesOverview {
  // 首页的盒子按什么排（见 src/lib/areas/order.ts 的 BOX_SORTS）。首页上的“排序”下拉框照它显示
  boxSort: BoxSort;
  boxes: BoxSummary[];
  // 还没放进任何盒子的藏品：几件，和露出来的那几件
  unassigned: { count: number; preview: ItemCard[] };
  total: number;
}

/** 一个盒子和它里面全部的卡片。 */
interface BoxView {
  id: string;
  name: string;
  sort: AreaSort;
  items: ItemCard[];
}

// 库里记的排序方式认不出来时（比如以后改了取值），当手动排列
export const sortOf = (area: Pick<Area, "sort">): AreaSort =>
  isAreaSort(area.sort) ? area.sort : "manual";

/**
 * 盒子里的卡片按什么排：手动排列的按拖出来的位置，其余的和搜索结果用同一套排序。
 * 每一种最后都再按位置、录入先后、编号排一遍：自动排的会排成一样的（同名的、同一刻录入的）也有个固定的先后。
 * 看到的是哪一个顺序，挪动时记下来的就是那一个（见 mutations.ts 的 freezeItemOrder）。
 */
export const orderOf = (sort: AreaSort): SQL[] => [
  ...(sort === "manual" ? [] : sortItems(sort)),
  asc(items.position),
  desc(items.createdAt),
  asc(items.id),
];

/**
 * 这几个盒子里各自排在最前面的几件。
 * 先给每个盒子里的藏品各编一遍号（窗口函数），只留前几个，所以盒子再大也只读那几行出来。
 */
async function previewsIn(
  spaceId: string,
  ids: string[],
  order: SQL[],
): Promise<CardRow[]> {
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

  return cardQuery()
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
  // 盒子按什么排记在空间上，先读出来才知道清单怎么排。卡片上的角标和副标题要按模板算
  const boxSort = await boxSortOf(db, spaceId);
  const [areaRows, templateRows] = await Promise.all([
    areasIn(spaceId, boxSort),
    listTemplates(spaceId),
  ]);
  const templates = new TemplateSet(templateRows);

  // 同一种排序的盒子一次查出来
  const manualIds = areaRows.flatMap((area) => (sortOf(area) === "manual" ? [area.id] : []));
  const bySort = SORT_KEYS.map((key) => ({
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
    boxSort,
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
  const id = firstParam(value);
  if (!id || !BOX_ID.test(id)) return null;
  return (await listAreas(spaceId)).find((area) => area.id === id) ?? null;
}
