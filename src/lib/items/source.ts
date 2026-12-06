// 作品和版本的来源。表单（浏览器）和服务器都用得上，这里不连数据库。

/**
 * 来源只有两种：目录的（公共目录里的，不归任何空间，谁也不能通过录入界面改它）
 * 和自己的（归某个空间，随时能改）。
 * 一层资料能不能编辑、界面上怎么标，都只看它，不看是从哪儿进到表单的（见 save.ts 和录入表单）。
 */
export type Source = "catalog" | "own";

/** 归属是空的（公共目录里的）就是目录的，否则是自己的。 */
export const sourceOf = (ownerSpaceId: string | null | undefined): Source =>
  ownerSpaceId == null ? "catalog" : "own";

/** 界面上的叫法。作品在界面上叫“东西”。 */
export const THING_LABELS: Record<Source, string> = {
  catalog: "目录里的东西",
  own: "自己录的东西",
};

export const EDITION_LABELS: Record<Source, string> = {
  catalog: "目录里的版本",
  own: "你填的版本",
};
