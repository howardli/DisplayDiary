// 列表、筛选相关的数据结构。服务器查询和界面共用。
import type { WorkNames } from "@/lib/catalog/names";
import type { Format, TemplateDef } from "@/lib/templates/registry";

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

/** 网格和陈列架上的一张卡片需要的信息，显示用的文字已经在服务器上算好。 */
export interface ItemCard extends WorkNames {
  id: string;
  title: string;
  // 所用作品的中文名和别名（见 WorkNames），显示在标题下面。卡片窄，名字只放前两个：中文名和最常用的那个别名。
  // 自由添加的藏品没有作品：中文名是 null，别名是空数组
  // 类别的编号
  category: string;
  createdAt: string;
  acquiredAt: string | null;
  // 失去日期。有值的就是已经不在手里的，卡片上要一眼看出来
  lostAt: string | null;
  // 藏品的主图，没有照片时是版本的官方封面，版本没有再用作品的。都没有时是 null
  cover: CardCover | null;
  // 卡片上栏位的宽高比（宽 ÷ 高），按类别用的模板来定（见 src/lib/images/layout.ts 的 slotRatioFor）。
  // 一行里的栏位都一样大，图片在里面按比例尽量填满
  slot: number;
  photoCount: number;
  format: Format | null;
  // 标题下面的小标签，比如平台、媒体格式、装帧
  badges: string[];
  // 标题下面的一行说明，比如版本名、地区
  subtitle: string;
}

export type SortKey = "recent" | "acquired" | "title";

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
