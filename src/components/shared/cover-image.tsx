import { mediaUrl } from "@/lib/images/url";
import { srcCandidates, srcSet, variantDims, type StoredImage } from "@/lib/images/variants";

/** 要显示的一张图：编号，加上库里记着的宽高（见 variants.ts 的 StoredImage）。 */
export interface CoverRef extends StoredImage {
  id: string;
}

/**
 * 按什么规矩给图：
 * - responsive：带上 srcset，让浏览器按显示的位置从几档里挑。列表里的卡片、缩略图用。
 * - natural：只取中图，按它自己的像素显示，不放大。详情页的主图用。
 * - full：取最好的那一档（有原图取原图）。放大查看用。
 */
export type CoverFit = "responsive" | "natural" | "full";

interface CoverImageProps {
  image: CoverRef;
  fit: CoverFit;
  // responsive 时必填：这张图在页面上显示得多宽，浏览器按它挑档
  sizes?: string;
  alt?: string;
  // 一打开页面就在视野里的图不等，直接加载
  eager?: boolean;
  className?: string;
}

/**
 * 显示一张封面或照片。宽高和 srcset 都按文件的真实像素写（见 variants.ts），
 * 浏览器才知道每一档够不够清楚、这张图本身是多大。这里不带任何脚本，服务器和客户端组件里都能用。
 */
export function CoverImage({
  image,
  fit,
  sizes,
  alt = "",
  eager = false,
  className,
}: CoverImageProps) {
  const dims = variantDims(image);
  const common = {
    className,
    decoding: "async" as const,
    loading: eager ? ("eager" as const) : ("lazy" as const),
  };

  if (fit === "responsive") {
    const candidates = srcCandidates(image, image.id);
    return (
      <img
        {...common}
        alt={alt}
        src={candidates[0].url}
        srcSet={srcSet(candidates)}
        sizes={sizes}
        width={dims.medium.width}
        height={dims.medium.height}
      />
    );
  }

  if (fit === "natural") {
    return (
      <img
        {...common}
        alt={alt}
        src={mediaUrl(image.id, "medium")}
        width={dims.medium.width}
        height={dims.medium.height}
      />
    );
  }

  // 目录里的封面没有单独存原图：取“原图”的地址交出来的也是中图，那就直接取中图
  const best = image.originalIsMedium ? "medium" : "original";
  return (
    <img
      {...common}
      alt={alt}
      src={mediaUrl(image.id, best)}
      width={dims[best].width}
      height={dims[best].height}
    />
  );
}
