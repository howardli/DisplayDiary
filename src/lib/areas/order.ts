import { SORT_LABELS, type SortKey } from "../items/types.ts";

/**
 * 盒子里的藏品按什么排。manual 是手动拖出来的顺序（默认）；
 * 其余三种和搜索结果的排序是同一套（见 src/lib/items/queries/cards.ts 的 sortItems）。
 */
export type AreaSort = "manual" | SortKey;

export const AREA_SORTS = ["manual", "recent", "acquired", "title"] as const satisfies readonly AreaSort[];

export const AREA_SORT_LABELS: Record<AreaSort, string> = {
  manual: "手动排列",
  ...SORT_LABELS,
};

export const isAreaSort = (value: unknown): value is AreaSort =>
  typeof value === "string" && (AREA_SORTS as readonly string[]).includes(value);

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
