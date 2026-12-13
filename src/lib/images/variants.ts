// 一张图在库里只记了一个宽高。这里是按它推出每一档的真实像素，以及交给浏览器挑的 srcset。
// 只放计算，客户端和服务器都能用：pipeline.ts 带着 sharp，只能在服务器上用。
import { SIZE_LIMITS, type ImageSize } from "./config.ts";
import { mediaUrl } from "./url.ts";

export interface Dims {
  width: number;
  height: number;
}

/**
 * 库里记着的一张图：摆正之后的宽高，以及“原图”“卡片图”是不是就是中图那个文件。
 * 宽高记的是最大那一档的；原图和中图是同一个文件时（来源上的图不比中图大，或者目录里的封面不存原图，见 pipeline.ts），
 * 记的宽高就是中图的，得当成中图的来推缩略图。卡片图只有自己上传的照片、长边超过 640 的才有自己的文件。
 */
export interface StoredImage {
  width: number;
  height: number;
  originalIsMedium: boolean;
  cardIsMedium: boolean;
}

/**
 * 装进 limit × limit 的框里，不放大。和 pipeline.ts 里 resize 的算法一样：
 * 按最长边算缩放的比例，两边用同一个比例，四舍五入到整像素。
 */
export function fitInside(width: number, height: number, limit: number): Dims {
  const scale = Math.min(1, limit / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** 四档各自的真实像素。 */
export function variantDims(image: StoredImage): Record<ImageSize, Dims> {
  const medium = fitInside(image.width, image.height, SIZE_LIMITS.medium);
  return {
    thumb: fitInside(image.width, image.height, SIZE_LIMITS.thumb),
    // 没有单独存卡片图时，取“卡片图”的地址交出来的也是中图
    card: image.cardIsMedium ? medium : fitInside(image.width, image.height, SIZE_LIMITS.card),
    medium,
    // 没有单独存原图时，取“原图”的地址交出来的也是中图
    original: image.originalIsMedium ? medium : { width: image.width, height: image.height },
  };
}

/** 交给浏览器挑的一档：地址和它的真实宽度。 */
export interface SrcCandidate {
  size: ImageSize;
  url: string;
  width: number;
}

/**
 * 这张图可以挑的几档，按宽度从小到大。share 是分享链接里的令牌（见 url.ts 的 mediaUrl），分享出去的公开页上要带。
 * 同一个文件只列一次；宽度一样的只留中图：质量比缩略图、卡片图高，又比原图小。
 * 描述符写的是文件的真实宽度，浏览器才知道每一档够不够清楚。写死成一个数的话，
 * 一个 300 像素宽的封面会被当成 1280 的：浏览器以为它够清楚，其实显示出来是放大的；
 * 需要更大的时候还会绕过它去取原图，哪怕原图和中图是同一个文件。
 */
export function srcCandidates(image: StoredImage, id: string, share?: string): SrcCandidate[] {
  const dims = variantDims(image);
  // 中图排在最后：宽度一样时它把前面的换掉。原图和中图是同一个文件时不去取原图的地址
  const sizes: ImageSize[] = image.originalIsMedium
    ? ["thumb", "card", "medium"]
    : ["thumb", "card", "original", "medium"];
  const byWidth = new Map<number, SrcCandidate>();
  for (const size of sizes) {
    byWidth.set(dims[size].width, { size, url: mediaUrl(id, size, share), width: dims[size].width });
  }
  return [...byWidth.values()].sort((a, b) => a.width - b.width);
}

export function srcSet(candidates: SrcCandidate[]): string {
  return candidates.map((candidate) => `${candidate.url} ${candidate.width}w`).join(", ");
}
