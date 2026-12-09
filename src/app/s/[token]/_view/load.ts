// 按令牌读出一个开着的分享要的全部数据：藏品的资料和主人能用的模板（卡片、字段的标签都要按他的模板来认）。
// 页面和它的 metadata 都要用，所以同一次请求里只查一次。
import { cache } from "react";
import { getItemDetail } from "@/lib/items/queries/detail";
import type { ItemDetail } from "@/lib/items/types";
import { findShare } from "@/lib/shares/queries";
import { listTemplates } from "@/lib/templates/queries";
import type { TemplateInfo } from "@/lib/templates/model";

export interface SharedItem {
  detail: ItemDetail;
  templates: TemplateInfo[];
}

/** 令牌对不上一个开着的分享时交回 null：分享关掉了、藏品删了，或者令牌根本不是那个样子。 */
export const loadSharedItem = cache(async (token: string): Promise<SharedItem | null> => {
  const share = await findShare(token);
  if (!share) return null;
  const [detail, templates] = await Promise.all([
    getItemDetail(share.spaceId, share.itemId),
    listTemplates(share.spaceId),
  ]);
  return detail ? { detail, templates } : null;
});
