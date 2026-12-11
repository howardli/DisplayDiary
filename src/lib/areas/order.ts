import { SORT_KEYS, SORT_LABELS, type SortKey } from "../items/types.ts";

/**
 * 盒子里的藏品按什么排。manual 是手动拖出来的顺序（默认）；
 * 其余三种和搜索结果的排序是同一套（见 src/lib/items/queries/cards.ts 的 sortItems）。
 */
export type AreaSort = "manual" | SortKey;

export const AREA_SORTS = ["manual", ...SORT_KEYS] as const satisfies readonly AreaSort[];

export const AREA_SORT_LABELS: Record<AreaSort, string> = {
  manual: "手动排列",
  ...SORT_LABELS,
};

export const isAreaSort = (value: unknown): value is AreaSort =>
  typeof value === "string" && (AREA_SORTS as readonly string[]).includes(value);

/**
 * 首页的盒子按什么排。manual 是手动排出来的顺序（默认）；recent 是最近新建的在前；
 * title 是按名称，和藏品用的是同一条拼音规则（见 src/lib/items/queries/sql.ts 的 byTitle）。
 * 记在空间上（src/db/base.ts 的 spaces.box_sort）：一个空间只有一个首页。排法在 queries.ts 的 boxOrderOf。
 */
export const BOX_SORTS = ["manual", "recent", "title"] as const;
export type BoxSort = (typeof BOX_SORTS)[number];

export const BOX_SORT_LABELS: Record<BoxSort, string> = {
  manual: "手动排列",
  recent: "最近新建",
  title: "名称",
};

export const isBoxSort = (value: unknown): value is BoxSort =>
  typeof value === "string" && (BOX_SORTS as readonly string[]).includes(value);

/**
 * 把一件藏品放进列表的第 index 位。
 * 藏品原来就在列表里时，先把它拿出来再放回去，所以也能用来调整顺序。
 * index 超出范围时放到最前或者最后；不是有效数字时放到最后。
 * 返回新的列表，不改动传进来的那一个。
 */
export function insertAt<T>(list: readonly T[], item: T, index: number): T[] {
  const others = list.filter((entry) => entry !== item);
  const at = Number.isFinite(index)
    ? Math.max(0, Math.min(Math.trunc(index), others.length))
    : others.length;
  const next = [...others];
  next.splice(at, 0, item);
  return next;
}
