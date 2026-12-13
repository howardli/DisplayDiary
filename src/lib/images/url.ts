import type { ImageSize } from "./config.ts";

/** 图片接口上带着分享令牌的那个参数的名字。分享出去的公开页上的图带着它（见 src/lib/shares/links.ts）。 */
export const SHARE_PARAM = "share";

/**
 * 给聊天软件的预览卡片用的那一档：不是存着的文件，接口拿中图现转成 JPEG
 * （见 src/app/media/[id]/route.ts 和 src/components/item-detail/presentation.ts 的 previewImage）。
 */
export const PREVIEW_SIZE = "preview";

/**
 * 图片地址。读取时要登录，所以这个地址离开浏览器就打不开。
 * share 是分享链接里的令牌：带着它，别人也能取到分享出去的那一件藏品的图（见 src/app/media/[id]/route.ts）。
 */
export function mediaUrl(
  id: string,
  size: ImageSize | typeof PREVIEW_SIZE,
  share?: string,
): string {
  return share
    ? `/media/${id}?size=${size}&${SHARE_PARAM}=${encodeURIComponent(share)}`
    : `/media/${id}?size=${size}`;
}
