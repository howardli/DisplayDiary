import sharp, { type Sharp } from "sharp";
import decodeHeic from "heic-decode";

// 三档尺寸的最长边。手机照片一般不会超过原图这一档。
export const SIZE_LIMITS = {
  thumb: 320,
  medium: 1280,
  original: 4096,
} as const;

export type ImageSize = keyof typeof SIZE_LIMITS;

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

// 超过 2 亿像素的图拒绝处理，免得把内存吃光。
const MAX_INPUT_PIXELS = 200_000_000;

const JPEG = { mime: "image/jpeg", ext: "jpg" } as const;
const PNG = { mime: "image/png", ext: "png" } as const;
const WEBP = { mime: "image/webp", ext: "webp" } as const;

const ORIGINAL_FORMATS = { jpeg: JPEG, png: PNG, webp: WEBP } as const;

type OriginalFormat = keyof typeof ORIGINAL_FORMATS;

export interface ImageVariant {
  data: Buffer;
  mime: string;
  ext: string;
}

export interface ProcessedImage {
  // 摆正之后的尺寸
  width: number;
  height: number;
  variants: Record<ImageSize, ImageVariant>;
}

/** 上传的不是能处理的图片，或者文件已经损坏。 */
export class UnsupportedImageError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "UnsupportedImageError";
  }
}

const HEIC_BRANDS = new Set(["mif1", "msf1", "heic", "heix", "hevc", "hevx"]);

// HEIC 文件开头第 4 到第 8 个字节是 ftyp，紧接着的 4 个字节是品牌。
export function isHeic(input: Buffer): boolean {
  if (input.length < 12) return false;
  return (
    input.toString("ascii", 4, 8) === "ftyp" &&
    HEIC_BRANDS.has(input.toString("ascii", 8, 12).trim())
  );
}

/**
 * 把上传的图片转成三档尺寸。
 * 输出一律按拍摄方向摆正，并且不带任何元数据，定位信息也一并去掉。
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  try {
    // 每一档都要重新起一条处理流水线，所以用函数来创建。
    let create: () => Sharp;
    let originalFormat: OriginalFormat;

    if (isHeic(input)) {
      // sharp 的预编译包不能解码 HEVC，先用 heic-decode 解出像素，它也会按拍摄方向摆正。
      const decoded = await decodeHeic({ buffer: input });
      const pixels = Buffer.from(
        decoded.data.buffer,
        decoded.data.byteOffset,
        decoded.data.byteLength,
      );
      create = () =>
        sharp(pixels, {
          raw: { width: decoded.width, height: decoded.height, channels: 4 },
        });
      // 解出来的永远带透明通道，要看实际像素里有没有透明。
      originalFormat = (await create().stats()).isOpaque ? "jpeg" : "png";
    } else {
      create = () =>
        sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" });
      const { format } = await create().metadata();
      // 原图尽量保持原来的格式：PNG 无损，WebP 继续用 WebP，其余存成 JPEG。
      originalFormat = format === "png" || format === "webp" ? format : "jpeg";
    }

    const oriented = () => create().rotate();
    const fit = (limit: number) => ({
      width: limit,
      height: limit,
      fit: "inside" as const,
      withoutEnlargement: true,
    });

    // 缩略图和中图统一存 WebP，体积小，浏览器都支持。
    const resized = oriented().resize(fit(SIZE_LIMITS.original));
    const encode: Record<OriginalFormat, () => Sharp> = {
      jpeg: () => resized.jpeg({ quality: 90 }),
      png: () => resized.png({ compressionLevel: 9 }),
      webp: () => resized.webp({ quality: 90 }),
    };
    const { data: original, info } = await encode[originalFormat]().toBuffer({
      resolveWithObject: true,
    });

    const medium = await oriented()
      .resize(fit(SIZE_LIMITS.medium))
      .webp({ quality: 82 })
      .toBuffer();
    const thumb = await oriented()
      .resize(fit(SIZE_LIMITS.thumb))
      .webp({ quality: 80 })
      .toBuffer();

    return {
      width: info.width,
      height: info.height,
      variants: {
        original: { data: original, ...ORIGINAL_FORMATS[originalFormat] },
        medium: { data: medium, ...WEBP },
        thumb: { data: thumb, ...WEBP },
      },
    };
  } catch (error) {
    if (error instanceof UnsupportedImageError) throw error;
    throw new UnsupportedImageError("无法识别这张图片", { cause: error });
  }
}

/** 每一档在存储里的路径，形式是“编号/尺寸.扩展名”。 */
export function storageKeys(
  id: string,
  image: ProcessedImage,
): Record<ImageSize, string> {
  const keys = {} as Record<ImageSize, string>;
  for (const size of Object.keys(SIZE_LIMITS) as ImageSize[]) {
    keys[size] = `${id}/${size}.${image.variants[size].ext}`;
  }
  return keys;
}
