// 添加藏品时的入口，以及从一个页面走到另一个页面时记在网址上的东西。
// 这里只有入口的名字和网址上的参数，不带表单内部的数据结构。
// 标题的字数、照片的张数两条上限也定义在这儿：提交上来的检查要用它们（见 items/payload.ts），
// 而 items 依赖这里，这里不能反过来依赖 items。

/** 从哪个入口进到表单来的。 */
export type FormEntry = "manual" | "photo" | "search";

const FORM_ENTRIES: readonly FormEntry[] = ["manual", "photo", "search"];

export const parseEntry = (value: string | string[] | undefined): FormEntry =>
  typeof value === "string" && (FORM_ENTRIES as readonly string[]).includes(value)
    ? (value as FormEntry)
    : "manual";

/** 标题最多这么多个字。搜索没找到、带着关键词来新建时，网址上的关键词先截到这个长度。 */
export const TITLE_MAX = 300;

/** 一件藏品最多几张照片。网址上的照片编号最多也只带这么多。 */
export const MAX_PHOTOS = 50;

/**
 * “保存并再来一个”回到原来的入口时，带上刚存好的那一件，到了那边浮一条提示（见 components/item-form/saved-notice.tsx）。
 * note 是保存时系统替人做了什么（见 items/save-note.ts），有的话提示里多一句。to 必须是站内的地址。
 */
export const SAVED_PARAMS = { id: "saved", title: "savedTitle", note: "savedNote" } as const;

export function withSaved(to: string, itemId: string, title: string, note?: string): string {
  const url = new URL(to, "http://local");
  url.searchParams.set(SAVED_PARAMS.id, itemId);
  url.searchParams.set(SAVED_PARAMS.title, title);
  if (note) url.searchParams.set(SAVED_PARAMS.note, note);
  return url.pathname + url.search;
}

// lib/add 不依赖任何模块，这里单独写标准 8-4-4-4-12 UUID 形态，挡住 36 个横线之类的非法串进 Postgres uuid 查询
const PHOTO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 网址上的照片编号：一串用逗号分开的 uuid。 */
export function parsePhotoIds(value: string | string[] | undefined): string[] {
  const text = Array.isArray(value) ? value[0] : value;
  return text
    ? text.split(",").filter((id) => PHOTO_UUID.test(id)).slice(0, MAX_PHOTOS)
    : [];
}

/** 把照片编号拼回网址参数。一张都没有时返回 undefined，不往网址上写。 */
export const photoParam = (ids: readonly string[]): string | undefined =>
  ids.length > 0 ? ids.join(",") : undefined;
