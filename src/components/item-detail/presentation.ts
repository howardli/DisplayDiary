// 一件藏品在详情页上怎么摆（见 item-body.tsx）：按它所在类别用的模板定用哪一份字段、画框的形状、版本的形态，
// 相册里从哪一张起。纯函数，不依赖 React。自己的详情页和分享出去的公开页都用它，所以两边看到的是同一个样子。
import { isFreeCategory } from "@/lib/categories/model";
import { slotRatioFor } from "@/lib/images/layout";
import { mediaUrl } from "@/lib/images/url";
import { variantDims } from "@/lib/images/variants";
import type { ItemDetail } from "@/lib/items/types";
import { FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { Format, TemplateDef } from "@/lib/templates/definition";
import { TemplateSet, templateOf, type TemplateInfo } from "@/lib/templates/model";
import { isFormat } from "@/lib/templates/values";
import { workNames } from "@/lib/works/names";
import type { GalleryPhoto } from "./photo-gallery";

/** 谁在看：主人自己，还是拿着分享链接来的人。 */
export type Viewer = "owner" | "guest";

export interface ItemPresentation {
  // 所在的类别用的模板。自由添加的没有，按 FREE_TEMPLATE 走，这样下面读字段的代码只有一套
  template: TemplateDef;
  // 画框的形状跟着类别用的模板走，和列表里这个类别的栏位一个形状（见 layout.ts 的 slotRatioFor）
  slot: number;
  format: Format | null;
}

/** templates 是这个空间能用的模板。detail 的主人是谁，就传谁的：自己建的类别和加的字段只有他那儿认得出来。 */
export function itemPresentation(detail: ItemDetail, templates: TemplateInfo[]): ItemPresentation {
  const template =
    templateOf(new TemplateSet(templates).forCategory(detail.category)) ?? FREE_TEMPLATE;
  const format = isFormat(detail.edition?.attributes.format) ? detail.edition.attributes.format : null;
  return { template, slot: slotRatioFor(template.id), format };
}

/** 藏品的一张图（照片或者封面）在库里的一行。界面不从表结构里拿类型，所以从 ItemDetail 上取。 */
type Image = ItemDetail["photos"][number];

/** 相册的第一张：藏品的主图；没有照片时是版本的官方封面，版本没有再用作品的。一张图都没有时是 null。 */
export const leadImage = (detail: ItemDetail): Image | null =>
  detail.photos[0] ?? detail.editionCover ?? detail.workCover;

/** 相册里的一张图：编号和它自己的像素尺寸。放大查看时取哪一档，由图片自己的记录决定。 */
function galleryPhoto({ id, width, height, originalKey, mediumKey }: Image): GalleryPhoto {
  return { id, width, height, originalIsMedium: originalKey === mediumKey };
}

/** 相册里从第一张起的图：藏品自己的照片；一张照片都没有时是 leadImage 挑出来的那张封面。 */
export function galleryImages(detail: ItemDetail): GalleryPhoto[] {
  if (detail.photos.length > 0) return detail.photos.map(galleryPhoto);
  const cover = leadImage(detail);
  return cover ? [galleryPhoto(cover)] : [];
}

/** 标题之外说明这是什么的几句：作品的中文名和别名、所在的类别。都没有时是一句通用的话。 */
export function itemSummary(detail: ItemDetail): string {
  const names = detail.work ? workNames(detail.work) : [];
  const category = detail.category && !isFreeCategory(detail.category) ? detail.category.name : null;
  return [...names, category].filter(Boolean).join(" · ") || "小物盒里的一件藏品";
}

/** 预览卡片上的图。path 是站内的地址，完整地址由调用的地方拼（见 src/app/s/[token]/page.tsx）。 */
export interface PreviewImage {
  path: string;
  width: number;
  height: number;
  type: string;
}

/**
 * 聊天软件的预览卡片上的图：相册的第一张。地址要带着分享令牌，来取图的是聊天软件的服务器，没有登录
 * （见 src/app/media/[id]/route.ts）。
 * 原图是 JPEG、PNG 的给原图，聊天软件对这两种格式最认；其余的（目录里的封面只存了 WebP）给中图。
 */
export function previewImage(detail: ItemDetail, token: string): PreviewImage | null {
  const image = leadImage(detail);
  if (!image) return null;
  const stored = galleryPhoto(image);
  const original =
    !stored.originalIsMedium && /^image\/(jpeg|png)$/.test(image.originalMime);
  const size = original ? "original" : "medium";
  return {
    path: mediaUrl(image.id, size, token),
    type: original ? image.originalMime : "image/webp",
    ...variantDims(stored)[size],
  };
}
