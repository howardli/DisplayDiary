// 藏品的数据结构：列表和筛选用的、录入时联想用的、详情页用的。服务器和界面共用，
// 所以这里不连数据库、不带 server-only：浏览器组件要的类型都从这儿拿，查询本身在 queries/ 里。
import type { Area, Edition, Item, Media, Tag, Work } from "../../db/schema.ts";
import type { CategoryInfo } from "../categories/model.ts";
import type { WorkNames } from "../works/names.ts";
import type { Source } from "./source.ts";
import type { Format, TemplateDef } from "../templates/definition.ts";

/**
 * 一张封面：编号，加上它自己的像素尺寸（摆正之后的）。
 * originalIsMedium 为 true 表示没有单独存原图，记的宽高就是中图的（目录里的封面都是这样，见 src/lib/images/pipeline.ts）。
 */
export interface CardCover {
  id: string;
  width: number;
  height: number;
  originalIsMedium: boolean;
}

/**
 * 网格和陈列架上的一张卡片需要的信息，显示用的文字已经在服务器上算好。
 * 所用作品的中文名和别名（见 WorkNames）显示在标题下面；自由添加的藏品没有作品：中文名是 null，别名是空数组。
 */
export interface ItemCard extends WorkNames {
  id: string;
  title: string;
  // 类别的编号
  category: string;
  // 失去日期。有值的就是已经不在手里的，卡片上要一眼看出来
  lostAt: string | null;
  // 正分享着（见 src/db/schema.ts 的 item_shares），卡片上标出来
  shared: boolean;
  // 藏品的主图，没有照片时是版本的官方封面，版本没有再用作品的。都没有时是 null
  cover: CardCover | null;
  // 卡片上栏位的宽高比（宽 ÷ 高），按类别用的模板来定（见 src/lib/images/layout.ts 的 slotRatioFor）。
  // 一行里的栏位都一样大，图片在里面按比例尽量填满
  slot: number;
  photoCount: number;
  // 标题下面的小标签，比如平台、媒体格式、装帧
  badges: string[];
  // 标题下面的一行说明，比如版本名、地区
  subtitle: string;
}

/** 搜索结果能按什么排。网址上的参数认它，盒子里的排序也用它（见 areas/order.ts）。 */
export const SORT_KEYS = ["recent", "acquired", "title"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const SORT_LABELS: Record<SortKey, string> = {
  recent: "最近录入",
  acquired: "最近入手",
  title: "名称",
};

export interface AttributeFilter {
  // 筛作品层的字段时，条件加在作品上；版本层、藏品层的同理
  layer: "work" | "edition" | "item";
  key: string;
  value: string;
}

export interface ItemFilters {
  q?: string;
  // 类别的编号
  category?: string;
  // 选中的类别用的模板，连同它实际用的字段。筛模板里的字段时要看它
  template?: TemplateDef;
  // 标签的名字，不分大小写
  tag?: string;
  format?: Format;
  attributes: AttributeFilter[];
  sort: SortKey;
  page: number;
}

export const PAGE_SIZE = 60;

export interface ItemPage {
  items: ItemCard[];
  total: number;
  page: number;
  pageCount: number;
}

// ---------- 录入时联想 ----------

/**
 * 录入时能选的一个版本，连同它的作品、封面和被引用的情况。
 * 联想列表（/api/lookup）、挑版本的卡片和表单共用；显示用的文字（templateName、summary）已经在服务器上算好。
 */
export interface EditionLookup {
  editionId: string;
  workId: string;
  workTitle: string;
  editionAttributes: Record<string, unknown>;
  workAttributes: Record<string, unknown>;
  // 作品的中文名和别名，显示在标题下面
  workChineseName: string | null;
  workAliases: string[];
  // 作品按哪个模板记的
  templateId: string;
  // 这个模板的名字，联想列表里标明是哪一类
  templateName: string;
  // 版本的说明，比如“PS5、Steam · 标准版”。显示用的文字已经在服务器上算好
  summary: string;
  // 已经有几个藏品用了这个版本
  itemCount: number;
  // 这个空间里最近一件用了这个版本的藏品
  latestItemId: string | null;
  // 版本的封面，版本没有时是作品的图（见 queries/sql.ts 的 coverEdition）
  coverMediaId: string | null;
  // 它所属的作品一共有几个可以选的版本
  siblings: number;
  // 作品的图：它最早的那个有封面的版本上的封面，没有时是 null。回到“选版本”那一步时显示它
  workCoverMediaId: string | null;
  // 版本自己的封面，没有时是 null。coverMediaId 在版本没有封面时顶上作品的图，这个不会。
  // 自己填的数字版带着封面时，表单要知道它原来就有，没换的话留着
  ownCoverMediaId: string | null;
  // 版本的来源：目录的只能引用，不能改，也不能换封面；自己填的能改（见 src/lib/items/source.ts）
  source: Source;
  // 作品的来源
  workSource: Source;
}

/**
 * 一个作品本身，不带它版本的情况。录入时联想用：单独列作品（queries/lookup.ts 的 workRows），
 * 或者带着版本一起（WorkLookup）。
 */
export interface WorkCore extends WorkNames {
  workId: string;
  title: string;
  // 作品按哪个模板记的
  templateId: string;
  // 模板的名字。跨着所有模板找的时候，联想列表里用它标明是哪一类
  templateName: string;
  // 作品自己填的信息，比如艺术家、作者
  attributes: Record<string, unknown>;
  // 作品的图：它最早的那个有封面的版本上的封面（见 queries/sql.ts 的 coverEdition），没有时是 null
  coverMediaId: string | null;
  // 东西的来源：目录的只能引用，不能改；自己录的能改
  source: Source;
}

/** 录入时能选的一个作品，连同它版本的情况。只有一个版本时把它带上，点一下就能选。 */
export interface WorkLookup extends WorkCore {
  // 这个空间里可以选的版本有几个
  editionCount: number;
  // 这个空间里有几件藏品用的是它的版本
  itemCount: number;
  // 只有一个版本时就是它：点一下直接选用
  onlyEdition?: EditionLookup;
  // 打的是一串 ISBN、这一行是对上的（见 queries/lookup.ts 的 lookupWorks）：对上的那一版。
  // 点这一行直接选用它，不用再在版本里挑
  isbnEdition?: EditionLookup;
  // 名字对不上、是按基本信息里的某一项找到的（作者、艺术家、开发商这些，见 lookup-match.ts）：那一项的文字，比如“作者：鲁迅”
  matchedBasic?: string;
}

// ---------- 详情页 ----------

interface WorkRelationView {
  type: string;
  workId: string;
  title: string;
}

/**
 * 自己录的一样东西，可能就是已经有的另一样东西（目录里的，或者这个空间以前录的）。
 * 挂着它的藏品上一直提示，点了“并过去”才并（见 queries/merge.ts 和 mutations.ts 的 mergeOwnThing）。
 * 显示用的文字已经在服务器上算好。
 */
export interface MergeCandidate extends WorkNames {
  workId: string;
  title: string;
  source: Source;
  // 是凭版本上的 ISBN 一样找到的；否则是按规矩认出来是同一样东西
  byIsbn: boolean;
  // 它的基本信息和版本的说明，比如“刘慈欣 · 平装 · 重庆出版社 · 2008”“Switch、PS5 等 10 个版本”
  summary: string;
  // 这个空间里已经有几件藏品在用它
  itemCount: number;
}

export interface ItemDetail {
  item: Item;
  // 所在的类别。万一它已经不在了（正常情况下删不掉有藏品的类别）就是 null
  category: CategoryInfo | null;
  edition: Edition | null;
  work: Work | null;
  // 挂的是自己录的东西时，它可能就是已经有的哪几样（见 queries/merge.ts）。别的时候是空的
  mergeCandidates: MergeCandidate[];
  photos: Media[];
  tags: Pick<Tag, "id" | "name">[];
  editionCover: Media | null;
  // 给这个作品显示的图：它最早的那个有封面的版本上的封面（见 queries/sql.ts 的 coverEdition）。版本没有封面时用它
  workCover: Media | null;
  // 放在哪个盒子里，没装盒时是 null
  area: Pick<Area, "id" | "name"> | null;
  // 从顶层盒子到所在盒子的完整路径（含当前盒）；没装盒时是空数组
  areaPath: Pick<Area, "id" | "name">[];
  // 这个作品指向别的作品的关系
  outgoing: WorkRelationView[];
  // 别的作品指向这个作品的关系
  incoming: WorkRelationView[];
  // 有几个藏品共用这个版本
  editionUseCount: number;
}
