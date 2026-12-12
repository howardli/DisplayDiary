import "server-only";
// 盒子的查询：首页顶层盒子与全空间树清单、一个盒子里的子盒子与藏品、没放进任何盒子的藏品。只能在服务器端使用。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上一律叫盒子。改动在 mutations.ts。
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
} from "drizzle-orm";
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
import type { BoxCrumb, BoxOption, BoxSummary } from "./model.ts";
import { isAreaSort, isBoxSort, type AreaSort, type BoxSort } from "./order.ts";
import {
  ancestorsOf,
  childrenMapOf,
  flattenAreaTree,
  pickSubtreePreview,
  previewSourceIds,
  subtreeIdsOf,
  subtreeTotalOf,
} from "./tree.ts";
import { toCard, type CardRow } from "../items/card-view.ts";
import { cardQuery, sortItems } from "../items/queries/cards.ts";

type AreaRow = Pick<Area, "id" | "name" | "parentId" | "sort" | "sortOrder">;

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
 * 首页顶层盒子的先后：手动排列的按排出来的先后；自动排的按最近新建，或者名称（和藏品用的是同一条拼音规则）。
 * 每一种最后都再按顺序号、名字排一遍：排成一样的时候先后也是固定的。看到的是哪一个顺序，
 * 挪动时记下来的就是那一个（见 mutations.ts 的 freezeBoxOrder）。
 */
export const boxOrderOf = (sort: BoxSort): SQL[] => {
  if (sort === "title") return [byTitle(areas.name), asc(areas.sortOrder), asc(areas.name)];
  if (sort === "recent") return [desc(areas.createdAt), asc(areas.sortOrder), asc(areas.name)];
  return [asc(areas.sortOrder), asc(areas.name)];
};

const areaColumns = {
  id: areas.id,
  name: areas.name,
  parentId: areas.parentId,
  sort: areas.sort,
  sortOrder: areas.sortOrder,
};

/** 一次性读出本空间全部盒子：顶层按空间的 boxSort 排，子盒子按各自的 sortOrder 排。 */
async function allAreasIn(spaceId: string, boxSort: BoxSort): Promise<AreaRow[]> {
  const [roots, children] = await Promise.all([
    db
      .select(areaColumns)
      .from(areas)
      .where(and(eq(areas.spaceId, spaceId), isNull(areas.parentId)))
      .orderBy(...boxOrderOf(boxSort)),
    db
      .select(areaColumns)
      .from(areas)
      .where(and(eq(areas.spaceId, spaceId), isNotNull(areas.parentId)))
      .orderBy(asc(areas.sortOrder), asc(areas.name)),
  ]);
  return [...roots, ...children];
}

/** 全空间盒子的树形扁平清单，按首页先后及各层子盒先后排好，带完整路径 path。 */
export async function listAreas(spaceId: string): Promise<BoxOption[]> {
  const boxSort = await boxSortOf(db, spaceId);
  return flattenAreaTree(await allAreasIn(spaceId, boxSort));
}

// 盒子卡片上，每个盒子露出排在最前面的几件
const BOX_PREVIEW_COUNT = 3;

interface BoxesOverview {
  // 首页的盒子按什么排（见 src/lib/areas/order.ts 的 BOX_SORTS）。首页上的“排序”下拉框照它显示
  boxSort: BoxSort;
  // 首页顶层盒子
  boxes: BoxSummary[];
  // 全空间所有盒子（树形扁平清单），首页整理时“移到…”和“删除”用
  allBoxes: BoxOption[];
  // 还没放进任何盒子的藏品：几件，和露出来的那几件
  unassigned: { count: number; preview: ItemCard[] };
  total: number;
}

/** 一个盒子页面要的全部数据：面包屑、子盒子汇总、直接放在里面的藏品、全空间盒子清单。 */
interface BoxView {
  id: string;
  name: string;
  parentId: string | null;
  sort: AreaSort;
  // 从顶层到直接父盒子的面包屑（不含自己）
  ancestors: BoxCrumb[];
  // 含自己和所有后代的盒子编号，盒内搜索和筛选覆盖整棵子树
  subtreeIds: string[];
  // 整棵子树（自己 + 所有子盒子）的藏品总数
  totalCount: number;
  // 直接子盒子，带各自的汇总件数和封面预览
  children: BoxSummary[];
  // 直接放在这个盒子里的藏品，按盒子自己定的方式排
  items: ItemCard[];
  // 全空间所有盒子（树形扁平清单），整理时“移到…”和“删除”用
  allBoxes: BoxOption[];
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

/** 一次查出本空间每个盒子（及未装盒）里的直接藏品件数。 */
async function directCountsIn(spaceId: string): Promise<Map<string | null, number>> {
  const rows = await db
    .select({ areaId: items.areaId, total: count() })
    .from(items)
    .where(eq(items.spaceId, spaceId))
    .groupBy(items.areaId);
  return new Map<string | null, number>(rows.map((row) => [row.areaId, row.total]));
}

/**
 * 为一批同级盒子（首页顶层，或某个盒子里的直接子盒子）算出件数、直接子盒数和封面预览。
 * 件数和预览都包含子盒子：直接藏品不够 3 张时，顺着子盒子按各自顺序补足。
 */
async function buildBoxSummaries(
  spaceId: string,
  allNodes: readonly AreaRow[],
  targets: readonly AreaRow[],
  templates: TemplateSet,
  directCounts: ReadonlyMap<string | null, number>,
): Promise<BoxSummary[]> {
  if (targets.length === 0) return [];

  const byId = new Map(allNodes.map((node) => [node.id, node]));
  const byParent = childrenMapOf(allNodes);

  // 只查凑齐预览所需的最少有藏品盒子，并按各自的排序方式分组一次查出
  const sourceIds = previewSourceIds(
    allNodes,
    targets.map((target) => target.id),
    directCounts,
    BOX_PREVIEW_COUNT,
  );
  const manualIds: string[] = [];
  const bySort = new Map<SortKey, string[]>(SORT_KEYS.map((key) => [key, []]));
  for (const id of sourceIds) {
    const node = byId.get(id);
    if (!node) continue;
    const sort = sortOf(node);
    if (sort === "manual") manualIds.push(id);
    else bySort.get(sort)?.push(id);
  }

  const previewGroups = await Promise.all([
    previewsIn(spaceId, manualIds, orderOf("manual")),
    ...SORT_KEYS.map((key) => previewsIn(spaceId, bySort.get(key) ?? [], orderOf(key))),
  ]);

  const directPreviews = new Map<string, ItemCard[]>();
  for (const row of previewGroups.flat()) {
    if (!row.areaId) continue;
    const list = directPreviews.get(row.areaId);
    const card = toCard(row, templates);
    if (list) list.push(card);
    else directPreviews.set(row.areaId, [card]);
  }

  return targets.map((target) => ({
    id: target.id,
    name: target.name,
    parentId: target.parentId,
    sort: sortOf(target),
    count: subtreeTotalOf(allNodes, target.id, directCounts),
    directCount: directCounts.get(target.id) ?? 0,
    childCount: byParent.get(target.id)?.length ?? 0,
    preview: pickSubtreePreview(allNodes, target.id, directPreviews, BOX_PREVIEW_COUNT),
  }));
}

/**
 * 首页要的全部数据：顶层盒子的汇总件数和封面预览、全空间盒子清单，还有没放进任何盒子的藏品。
 */
export async function listBoxesOverview(
  spaceId: string,
  sort: SortKey,
): Promise<BoxesOverview> {
  const boxSort = await boxSortOf(db, spaceId);
  const [allNodes, templateRows, directCounts, unassignedRows] = await Promise.all([
    allAreasIn(spaceId, boxSort),
    listTemplates(spaceId),
    directCountsIn(spaceId),
    cardQuery()
      .where(and(eq(items.spaceId, spaceId), isNull(items.areaId)))
      .orderBy(...sortItems(sort))
      .limit(BOX_PREVIEW_COUNT),
  ]);
  const templates = new TemplateSet(templateRows);
  const roots = allNodes.filter((node) => node.parentId === null);
  const boxes = await buildBoxSummaries(spaceId, allNodes, roots, templates, directCounts);
  const unassigned = {
    count: directCounts.get(null) ?? 0,
    preview: unassignedRows.map((row) => toCard(row, templates)),
  };

  let total = 0;
  for (const value of directCounts.values()) total += value;

  return {
    boxSort,
    boxes,
    allBoxes: flattenAreaTree(allNodes),
    unassigned,
    total,
  };
}

/**
 * 一个盒子页面要的全部数据：面包屑、子盒子、直接藏品、子树总数和全空间盒子清单。
 * 找不到或者不属于这个空间时返回 null。
 */
export async function getBox(spaceId: string, boxId: string): Promise<BoxView | null> {
  const boxSort = await boxSortOf(db, spaceId);
  const allNodes = await allAreasIn(spaceId, boxSort);
  const box = allNodes.find((node) => node.id === boxId);
  if (!box) return null;

  const sort = sortOf(box);
  const directChildren = childrenMapOf(allNodes).get(boxId) ?? [];
  const [rows, templateRows, directCounts] = await Promise.all([
    cardQuery()
      .where(and(eq(items.spaceId, spaceId), eq(items.areaId, boxId)))
      .orderBy(...orderOf(sort)),
    listTemplates(spaceId),
    directCountsIn(spaceId),
  ]);
  const templates = new TemplateSet(templateRows);
  const children = await buildBoxSummaries(
    spaceId,
    allNodes,
    directChildren,
    templates,
    directCounts,
  );

  return {
    id: box.id,
    name: box.name,
    parentId: box.parentId,
    sort,
    ancestors: ancestorsOf(allNodes, box.id),
    subtreeIds: subtreeIdsOf(allNodes, box.id),
    totalCount: subtreeTotalOf(allNodes, box.id, directCounts),
    children,
    items: rows.map((row) => toCard(row, templates)),
    allBoxes: flattenAreaTree(allNodes),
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
): Promise<BoxOption | null> {
  const id = firstParam(value);
  if (!id || !BOX_ID.test(id)) return null;
  return (await listAreas(spaceId)).find((area) => area.id === id) ?? null;
}
