import sharp, { type Sharp } from "sharp";
import decodeHeic from "heic-decode";
// 这个文件会被目录导入的脚本用 node 直接加载，所以相对路径要带上扩展名。
import { IMAGE_SIZES, SIZE_LIMITS, type ImageSize } from "./config.ts";

// 超过 2 亿像素的图拒绝处理，免得把内存吃光。
const MAX_INPUT_PIXELS = 200_000_000;

const JPEG = { mime: "image/jpeg", ext: "jpg" } as const;
const PNG = { mime: "image/png", ext: "png" } as const;
const WEBP = { mime: "image/webp", ext: "webp" } as const;

const ORIGINAL_FORMATS = { jpeg: JPEG, png: PNG, webp: WEBP } as const;

type OriginalFormat = keyof typeof ORIGINAL_FORMATS;

interface ImageVariant {
  data: Buffer;
  mime: string;
  ext: string;
}

export interface ProcessedImage {
  // 摆正之后的尺寸
  width: number;
  height: number;
  variants: Record<ImageSize, ImageVariant>;
  // 没有单独存原图：“原图”一档就是中图，两档的存储路径指同一个文件（见 storageKeys）
  originalIsMedium: boolean;
}

/** 图片存成哪几档。 */
export interface ProcessOptions {
  // 要不要单独存原图，默认存。目录里的封面不存：来源上的图多半比中图还小，原图占八成空间，
  // 界面上却只看中图和缩略图（见 src/lib/catalog/store/covers.ts 的 storeCover）
  keepOriginal?: boolean;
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

// 解码 HEIC 前先扫描 ISOBMFF 容器里的 ispe（Image Spatial Extents）盒，
// 防止恶意 HEIC 在文件头声明超大宽高，让 heic-decode 一次性分配数 GB 像素缓冲（OOM）。
const HEIC_CONTAINERS = new Set(["meta", "iprp", "ipco"]);

/** 读出 HEIC 文件头声明的最大像素面积；如果有任何 ispe 超过像素上限，解码前直接拒绝。 */
export function assertHeicPixelsWithinLimit(
  input: Buffer,
  maxPixels = MAX_INPUT_PIXELS,
): void {
  const scan = (start: number, end: number, depth: number) => {
    if (depth > 8) return;
    let offset = start;
    while (offset + 8 <= end) {
      const rawSize = input.readUInt32BE(offset);
      const type = input.toString("ascii", offset + 4, offset + 8);
      let header = 8;
      let boxSize = rawSize;
      if (rawSize === 1) {
        if (offset + 16 > end) break;
        const large = Number(input.readBigUInt64BE(offset + 8));
        if (!Number.isSafeInteger(large) || large < 16) break;
        header = 16;
        boxSize = large;
      } else if (rawSize === 0) {
        boxSize = end - offset;
      } else if (rawSize < 8) {
        break;
      }
      const boxEnd = Math.min(offset + boxSize, end);
      const bodyStart = offset + header;
      if (type === "ispe" && bodyStart + 12 <= boxEnd) {
        const width = input.readUInt32BE(bodyStart + 4);
        const height = input.readUInt32BE(bodyStart + 8);
        if (width === 0 || height === 0 || width * height > maxPixels) {
          throw new UnsupportedImageError("图片尺寸超过限制");
        }
      } else if (HEIC_CONTAINERS.has(type)) {
        // meta 是 FullBox，正文前有 4 字节的 version + flags
        const childStart = type === "meta" ? bodyStart + 4 : bodyStart;
        if (childStart < boxEnd) scan(childStart, boxEnd, depth + 1);
      }
      if (boxEnd <= offset) break;
      offset = boxEnd;
    }
  };
  scan(0, input.length, 0);
}

/**
 * 把图片转成几档尺寸，默认三档（原图、中图、缩略图）；keepOriginal 为 false 时只留中图和缩略图。
 * 输出一律按拍摄方向摆正，并且不带任何元数据，定位信息也一并去掉。
 */
export async function processImage(
  input: Buffer,
  { keepOriginal = true }: ProcessOptions = {},
): Promise<ProcessedImage> {
  try {
    // 每一档都要重新起一条处理流水线，所以用函数来创建。
    let create: () => Sharp;
    let originalFormat: OriginalFormat = "jpeg";

    if (isHeic(input)) {
      // 解码前先检查文件头声明的宽高，避免 heic-decode 直接按恶意尺寸分配超大像素数组
      assertHeicPixelsWithinLimit(input);
      // sharp 的预编译包不能解码 HEVC，先用 heic-decode 解出像素，它也会按拍摄方向摆正。
      const decoded = await decodeHeic({ buffer: input });
      if (decoded.width * decoded.height > MAX_INPUT_PIXELS) {
        throw new UnsupportedImageError("图片尺寸超过限制");
      }
      const pixels = Buffer.from(
        decoded.data.buffer,
        decoded.data.byteOffset,
        decoded.data.byteLength,
      );
      create = () =>
        sharp(pixels, {
          raw: { width: decoded.width, height: decoded.height, channels: 4 },
          limitInputPixels: MAX_INPUT_PIXELS,
        });
      // 解出来的永远带透明通道，要看实际像素里有没有透明。不存原图就不用看了
      if (keepOriginal) originalFormat = (await create().stats()).isOpaque ? "jpeg" : "png";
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
    const { data: mediumData, info: mediumInfo } = await oriented()
      .resize(fit(SIZE_LIMITS.medium))
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    const thumb = await oriented()
      .resize(fit(SIZE_LIMITS.thumb))
      .webp({ quality: 80 })
      .toBuffer();
    const medium = { data: mediumData, ...WEBP };

    // 不存原图：尺寸记中图的，“原图”一档也是它
    if (!keepOriginal) {
      return {
        width: mediumInfo.width,
        height: mediumInfo.height,
        variants: { original: medium, medium, thumb: { data: thumb, ...WEBP } },
        originalIsMedium: true,
      };
    }

    const resized = oriented().resize(fit(SIZE_LIMITS.original));
    const encode: Record<OriginalFormat, () => Sharp> = {
      jpeg: () => resized.jpeg({ quality: 90 }),
      png: () => resized.png({ compressionLevel: 9 }),
      webp: () => resized.webp({ quality: 90 }),
    };
    const { data: original, info } = await encode[originalFormat]().toBuffer({
      resolveWithObject: true,
    });

    return {
      width: info.width,
      height: info.height,
      variants: {
        original: { data: original, ...ORIGINAL_FORMATS[originalFormat] },
        medium,
        thumb: { data: thumb, ...WEBP },
      },
      originalIsMedium: false,
    };
  } catch (error) {
    if (error instanceof UnsupportedImageError) throw error;
    throw new UnsupportedImageError("无法识别这张图片", { cause: error });
  }
}

/**
 * 每一档在存储里的路径，形式是“编号/尺寸.扩展名”。
 * 没有单独存原图时，“原图”的路径就是中图的。
 */
export function storageKeys(
  id: string,
  image: ProcessedImage,
): Record<ImageSize, string> {
  const keys = {} as Record<ImageSize, string>;
  for (const size of IMAGE_SIZES) {
    keys[size] = `${id}/${size}.${image.variants[size].ext}`;
  }
  if (image.originalIsMedium) keys.original = keys.medium;
  return keys;
}

/** 要写进存储的文件，一个路径一份：原图和中图是同一个文件时只算一次。 */
export function imageFiles(
  keys: Record<ImageSize, string>,
  image: ProcessedImage,
): [key: string, data: Buffer][] {
  const files = new Map<string, Buffer>();
  for (const size of IMAGE_SIZES) {
    files.set(keys[size], image.variants[size].data);
  }
  return [...files];
}
