// 添加藏品时的入口，以及从一个页面走到另一个页面时记在网址上的东西。
// 这里只有入口的名字和网址上的参数，不带表单内部的数据结构。

/** 从哪个入口进到表单来的。 */
export type FormEntry = "manual" | "photo" | "search";

export const FORM_ENTRIES: readonly FormEntry[] = ["manual", "photo", "search"];

export const parseEntry = (value: string | string[] | undefined): FormEntry =>
  typeof value === "string" && (FORM_ENTRIES as readonly string[]).includes(value)
    ? (value as FormEntry)
    : "manual";

/**
 * “保存并再来一个”回到原来的入口时，带上刚存好的那一件，到了那边浮一条提示。
 * note 是保存时系统替人做了什么（见 save-note.ts），有的话提示里多一句。to 必须是站内的地址。
 */
export function withSaved(to: string, itemId: string, title: string, note?: string): string {
  const url = new URL(to, "http://local");
  url.searchParams.set("saved", itemId);
  url.searchParams.set("savedTitle", title);
  if (note) url.searchParams.set("savedNote", note);
  return url.pathname + url.search;
}

/** 网址上的照片编号：一串用逗号分开的 uuid。 */
export function parsePhotoIds(value: string | string[] | undefined): string[] {
  const text = Array.isArray(value) ? value[0] : value;
  return text ? text.split(",").filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 50) : [];
}

/** 把照片编号拼回网址参数。一张都没有时返回 undefined，不往网址上写。 */
export const photoParam = (ids: readonly string[]): string | undefined =>
  ids.length > 0 ? ids.join(",") : undefined;
