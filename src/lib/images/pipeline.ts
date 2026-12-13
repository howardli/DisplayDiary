import sharp, { type Sharp } from "sharp";
import decodeHeic from "heic-decode";
// 这个文件会被目录导入的脚本用 node 直接加载，所以相对路径要带上扩展名。
import { IMAGE_SIZES, SIZE_LIMITS, type ImageSize } from "./config.ts";
import { assertHeicPixelsWithinLimit, heicColour, isHeic, isWideGamut, p3ToSrgb } from "./heic.ts";

// 超过 2 亿像素的图拒绝处理，免得把内存吃光。
const MAX_INPUT_PIXELS = 200_000_000;

/** 四档都存成 WebP：同样的画质比 JPEG 小一两成，截图和透明的图小得更多，透明的图还能带着透明通道存，浏览器都支持。 */
export const WEBP = { mime: "image/webp", ext: "webp" } as const;

// 四档的质量（0 到 100）。缩略图页面上到处都是、又只有一点点大，压得狠一些；
// 卡片图和中图是给人看的，质量一样；“原图”一档是放大查看用的，看的人是凑近了看的，质量给高一些。
const QUALITY = { thumb: 80, card: 82, medium: 82, original: 85 } as const satisfies Record<
  ImageSize,
  number
>;

export interface ProcessedImage {
  // 摆正之后的尺寸
  width: number;
  height: number;
  // 每一档交出去的文件，都是 WebP。没有自己文件的那一档（见下面的 stored），这里就是它借用的那一档的同一份
  variants: Record<ImageSize, Buffer>;
  // 哪几档有自己的文件。一张图不比上一档大时，这一档就不另存，两档的存储路径指同一个文件（见 storageKeys）；
  // 不存原图（目录里的封面）时，原图那一档也是借中图的
  stored: Record<ImageSize, boolean>;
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

// 缩进 limit × limit 的框里，不放大
const fit = (limit: number) => ({
  width: limit,
  height: limit,
  fit: "inside" as const,
  withoutEnlargement: true,
});

/**
 * 把图片转成四档尺寸（原图、中图、卡片图、缩略图），keepOriginal 为 false 时不存原图。
 * 输出一律按拍摄方向摆正，并且不带任何元数据：EXIF（连同拍摄时间和定位）、XMP、IPTC、ICC 配置文件都不会写进输出，
 * 每一档都是重新编码出来的文件。颜色一律是 sRGB：JPEG、PNG、WebP 上带着配置文件的（比如 iPhone 的 Display P3）
 * 由 sharp 换算，HEIC 由 heic.ts 换算。
 */
export async function processImage(
  input: Buffer,
  { keepOriginal = true }: ProcessOptions = {},
): Promise<ProcessedImage> {
  try {
    // 每一档都要重新起一条处理流水线，所以用函数来创建。
    let create: () => Sharp;
    // 摆正之后的长边：各档要不要另存按它来定
    let longEdge: number;

    if (isHeic(input)) {
      // 解码前先检查文件头声明的宽高，避免 heic-decode 直接按恶意尺寸分配超大像素数组
      assertHeicPixelsWithinLimit(input, MAX_INPUT_PIXELS);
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
      // 它只管解码，不换算颜色：照片是 Display P3 的话，给出来的还是 P3 的数值。这里换到 sRGB
      if (isWideGamut(heicColour(input))) p3ToSrgb(pixels);
      longEdge = Math.max(decoded.width, decoded.height);
      // 解出来的永远带着透明通道：里面真有透明，WebP 就存透明通道；全是完全不透明的，sharp 转的时候自己会去掉
      create = () =>
        sharp(pixels, {
          raw: { width: decoded.width, height: decoded.height, channels: 4 },
          limitInputPixels: MAX_INPUT_PIXELS,
        });
    } else {
      create = () =>
        sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" });
      // 方向标记只是把宽高对调，长边不变。读不出尺寸的当作很大，每一档都另存
      const { width, height } = await create().metadata();
      longEdge = width && height ? Math.max(width, height) : Number.POSITIVE_INFINITY;
    }

    // 一档：先按拍摄方向摆正，再缩进 limit × limit 的框里（不放大），最后转成 WebP。
    // 元数据是在重新编码时丢掉的：sharp 不调 withMetadata 就不把输入的元数据写进输出。
    const encode = async (size: ImageSize) => {
      const { data, info } = await create()
        .rotate()
        .resize(fit(SIZE_LIMITS[size]))
        .webp({ quality: QUALITY[size] })
        .toBuffer({ resolveWithObject: true });
      return { data, width: info.width, height: info.height };
    };

    // 从小到大一档一档地转。这一张图不比上一档大（它的长边本来就装得进上一档）时，这一档就不另存：
    // 像素一样多，接着用上一档的文件。缩略图最小，一定有；不存原图时，原图那一档也是借中图的。
    const [smallest, ...larger] = IMAGE_SIZES;
    let last = await encode(smallest);
    const variants = { [smallest]: last.data } as Record<ImageSize, Buffer>;
    const stored = { [smallest]: true } as Record<ImageSize, boolean>;
    // 到现在为止最近存下来的一档的长边
    let edge = Math.min(longEdge, SIZE_LIMITS[smallest]);
    for (const size of larger) {
      const own = Math.min(longEdge, SIZE_LIMITS[size]) > edge && (keepOriginal || size !== "original");
      if (own) {
        last = await encode(size);
        edge = Math.min(longEdge, SIZE_LIMITS[size]);
      }
      variants[size] = last.data;
      stored[size] = own;
    }
    // 记的是最大那一档的尺寸
    return { width: last.width, height: last.height, variants, stored };
  } catch (error) {
    if (error instanceof UnsupportedImageError) throw error;
    throw new UnsupportedImageError("无法识别这张图片", { cause: error });
  }
}

/**
 * 给聊天软件的预览卡片用的图：把中图现转成 JPEG。
 * 存着的几档都是 WebP，聊天软件读预览卡片上的图时多半只认 JPEG、PNG，所以那一处单独要一份 JPEG
 * （见 src/app/media/[id]/route.ts）。只在聊天软件来取的时候才转，不占存储。透明的地方垫成白色：JPEG 存不了透明。
 */
export async function previewJpeg(medium: Buffer): Promise<Buffer> {
  return sharp(medium)
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: QUALITY.medium })
    .toBuffer();
}

/**
 * 从一张存着的中图里压出卡片那一档。新存进来的图片在 processImage 里就有了这一档；
 * 这里是给以前的图片补的（见 scripts/media-cards.mts）。
 */
export async function cardTier(medium: Buffer): Promise<Buffer> {
  return sharp(medium).resize(fit(SIZE_LIMITS.card)).webp({ quality: QUALITY.card }).toBuffer();
}

/** 一档自己的文件在存储里的路径：编号/尺寸.扩展名。给以前的图片补某一档的脚本也按它写文件。 */
export function tierKey(id: string, size: ImageSize): string {
  return `${id}/${size}.${WEBP.ext}`;
}

/**
 * 每一档在存储里的路径。没有自己文件的那一档，路径就是它下面最近那一档的。
 */
export function storageKeys(
  id: string,
  image: ProcessedImage,
): Record<ImageSize, string> {
  const keys = {} as Record<ImageSize, string>;
  let previous = "";
  for (const size of IMAGE_SIZES) {
    if (image.stored[size]) previous = tierKey(id, size);
    keys[size] = previous;
  }
  return keys;
}

/** 要写进存储的文件，一个路径一份：借用的那几档和被借的那一档是同一个文件。 */
export function imageFiles(
  keys: Record<ImageSize, string>,
  image: ProcessedImage,
): [key: string, data: Buffer][] {
  const files = new Map<string, Buffer>();
  for (const size of IMAGE_SIZES) {
    files.set(keys[size], image.variants[size]);
  }
  return [...files];
}
