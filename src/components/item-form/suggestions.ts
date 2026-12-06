// 录入时搜到的作品和版本，从 /api/lookup 来的。联想列表、选版本的卡片和表单共用。

import type { WorkNames } from "@/lib/catalog/names";
import type { Source } from "@/lib/items/source";
import type { Attributes } from "@/lib/templates/validation";

export interface EditionSuggestion {
  editionId: string;
  workId: string;
  workTitle: string;
  editionAttributes: Attributes;
  workAttributes: Attributes;
  // 作品的中文名和别名，显示在标题下面
  workChineseName: string | null;
  workAliases: string[];
  // 作品按哪个模板记的
  templateId: string;
  // 模板的名字。跨着所有模板找的时候，每行标明是哪一类
  templateName: string;
  // 这个版本的说明，比如“PS5、Steam · 标准版”。服务器上已经按模板算好了
  summary: string;
  itemCount: number;
  // 这个空间里最近一件用了这个版本的藏品
  latestItemId: string | null;
  // 版本的封面，版本没有时是作品的图（它最早的那个有封面的版本的封面）
  coverMediaId: string | null;
  // 它所属的作品一共有几个版本
  siblings: number;
  // 作品的图：它最早的那个有封面的版本上的封面，没有时是 null。回到“选版本”那一步、在它下面自己填新版本时显示它
  workCoverMediaId: string | null;
  // 版本自己的封面，没有时是 null。coverMediaId 没带封面时会顶上作品的图，这个不会
  ownCoverMediaId: string | null;
  // 版本的来源：目录的只能引用，不能改，也不能换封面；自己填的能改（见 src/lib/items/source.ts）
  source: Source;
  workSource: Source;
}

/** 联想列表里的一个作品。中文名和别名（见 WorkNames）显示在标题下面：没有中文名的是 null，没有别名的是空数组。 */
export interface WorkSuggestion extends WorkNames {
  workId: string;
  title: string;
  // 作品按哪个模板记的，以及模板的名字
  templateId: string;
  templateName: string;
  // 作品自己填的信息，比如艺术家、作者
  attributes: Attributes;
  // 作品的图：它最早的那个有封面的版本上的封面（作品自己不存封面），没有时是 null
  coverMediaId: string | null;
  // 东西的来源：目录的只能引用，不能改；自己录的能改
  source: Source;
  // 这个空间里可以选的版本有几个
  editionCount: number;
  // 这个空间里有几件藏品用的是它的版本
  itemCount: number;
  // 只有一个版本时就是它：点一下直接选用
  onlyEdition?: EditionSuggestion;
}

/**
 * 贴了一个豆瓣的条目链接之后，/api/catalog 的回答：
 * 收进了公共目录（imported 是这次才收的，existing 是原来就有），edition 是可以直接选用的那个版本；
 * 或者没成，message 是一句说明。
 */
export type CatalogImport =
  | { status: "imported"; edition: EditionSuggestion; coverMissing: boolean }
  | { status: "existing"; edition: EditionSuggestion; coverMissing: boolean }
  // 豆瓣上没有这个条目，或者它已经不在了
  | { status: "not_found" }
  // 被豆瓣拦了（或者在歇着不去问），message 是一句说明
  | { status: "blocked"; message: string }
  // 链接不对、登录状态过期、服务器出错，message 是一句说明
  | { status: "error"; message: string };
