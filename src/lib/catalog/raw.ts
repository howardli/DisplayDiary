// 从存下来的原始资料（external_ids.raw 这样的 JSON）里读出一项：文字、数字、文字数组。
// 读不出、或者不是这个类型时给回 null 或者空数组。导入、重算、算专辑的几处都从这里读，写法只此一份。

/** 一项文字。空字符串当作没有。 */
export const textOf = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

/** 一项数字。 */
export const numberOf = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** 一串文字。不是文字的项丢掉，不是数组时是空数组。 */
export const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
