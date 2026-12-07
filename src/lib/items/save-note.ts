// 保存时系统替人做了什么，保存完了要说一声。表单、保存和详情页共用，这里不连数据库。

export const SAVE_NOTES = ["adopted", "reused"] as const;

export type SaveNote = (typeof SAVE_NOTES)[number];

/**
 * 网址上带着的是哪一句（见 src/lib/items/actions.ts）。不认识的不算。
 * value 是 Next 交给页面的查询参数：没给时是 undefined，给重了是数组。
 */
export const parseSaveNote = (value: unknown): SaveNote | undefined =>
  typeof value === "string" && (SAVE_NOTES as readonly string[]).includes(value)
    ? (value as SaveNote)
    : undefined;

/** 这一句怎么说。 */
export function saveNoteText(note: SaveNote): string {
  switch (note) {
    // 手填保存时认出了这样东西之前就录过，归到了它下面（见 save.ts 和 same-thing.ts）
    case "adopted":
      return "这样东西之前就录过：这一件归到了它下面，没有另录一个。";
    // 在已有的东西下自己填的版本，资料和它名下某个版本一模一样，用的是那个
    case "reused":
      return "填的这一版之前就有了：用的是它，没有另建一个。";
  }
}
