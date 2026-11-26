import type { ImageSize } from "@/lib/images/pipeline";

/** 图片地址。读取时要登录，所以这个地址离开浏览器就打不开。 */
export function mediaUrl(id: string, size: ImageSize): string {
  return `/media/${id}?size=${size}`;
}

export const IMAGE_SIZES = ["thumb", "medium", "original"] as const satisfies readonly ImageSize[];
