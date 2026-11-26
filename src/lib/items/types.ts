// 列表、筛选相关的数据结构。服务器查询和界面共用。
import type { CategoryId, Format } from "@/lib/categories/registry";

/** 网格和陈列架上的一张卡片需要的信息，显示用的文字已经在服务器上算好。 */
export interface ItemCard {
  id: string;
  title: string;
  category: CategoryId;
  createdAt: string;
  acquiredAt: string | null;
  // 藏品的主图，没有照片时是版本的官方封面
  coverMediaId: string | null;
  photoCount: number;
  format: Format | null;
  // 卡片角上的标签，比如平台、媒体格式
  badges: string[];
  // 标题下面的一行说明，比如版本名、地区
  subtitle: string;
}

export type SortKey = "recent" | "acquired" | "title";

export const SORT_LABELS: Record<SortKey, string> = {
  recent: "最近录入",
  acquired: "最近入手",
  title: "标题",
};

export interface AttributeFilter {
  layer: "edition" | "item";
  key: string;
  value: string;
}

export interface ItemFilters {
  q?: string;
  category?: CategoryId;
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
