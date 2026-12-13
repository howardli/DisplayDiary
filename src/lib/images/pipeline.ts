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
  // 每一档交出去的文件，都是 WebP。没有自己文件的那一档，这里就是它借用的那一档的同一份
  variants: Record<ImageSize, Buffer>;
  // 每一档用的是哪一档的文件：有自己的文件的就是它自己，没有的就是它借用的那一档（怎么借见 processImage）
  fileOf: Record<ImageSize, ImageSize>;
}

/** 图片存成哪几档，看这张图是哪儿来的。 */
export interface ProcessOptions {
  // photo（默认）是自己上传的照片：四档都可能存。
  // cover 是目录里的封面（从豆瓣、LaunchBox 下载的）：只存缩略图和中图，和以前一样
  // （见 src/lib/catalog/store/covers.ts 的 storeCover）。不存原图是因为来源上的图多半比中图还小，原图占八成空间；
  // 不存卡片图是因为来源多半不到一千像素，卡片图比中图小不了多少，存了不划算
  kind?: "photo" | "cover";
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
 * 把图片转成四档尺寸（原图、中图、卡片图、缩略图）；目录里的封面（kind 为 cover）只存缩略图和中图。
 * 输出一律按拍摄方向摆正，并且不带任何元数据：EXIF（连同拍摄时间和定位）、XMP、IPTC、ICC 配置文件都不会写进输出，
 * 每一档都是重新编码出来的文件。颜色一律是 sRGB：JPEG、PNG、WebP 上带着配置文件的（比如 iPhone 的 Display P3）
 * 由 sharp 换算，HEIC 由 heic.ts 换算。
 */
export async function processImage(
  input: Buffer,
  { kind = "photo" }: ProcessOptions = {},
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

    // 每一档的长边：这张图本身没那么大时就是它自己的长边（不放大）
    const edgeOf = (size: ImageSize) => Math.min(longEdge, SIZE_LIMITS[size]);

    // 哪几档有自己的文件。缩略图最小，一定有。目录里的封面照它一直以来的样子另有中图一份，哪怕和缩略图一样大；
    // 自己上传的照片每一档都看：这一张图不比已经存下来的那一档大时，这一档就不另存，接着用那一档的文件
    const own = { thumb: true } as Record<ImageSize, boolean>;
    let storedEdge = edgeOf("thumb");
    for (const size of IMAGE_SIZES) {
      if (size === "thumb") continue;
      own[size] = kind === "cover" ? size === "medium" : edgeOf(size) > storedEdge;
      if (own[size]) storedEdge = edgeOf(size);
    }

    // 有自己文件的各档，从小到大一档一档地转。记的是最大那一档的尺寸
    const files = {} as Record<ImageSize, Buffer>;
    let width = 0;
    let height = 0;
    for (const size of IMAGE_SIZES) {
      if (!own[size]) continue;
      const encoded = await encode(size);
      files[size] = encoded.data;
      width = encoded.width;
      height = encoded.height;
    }

    // 没有自己文件的档用哪一档的文件。取这一档的人要的是不小于这一档的图，所以用下一个有文件的档的
    // （封面的卡片图、原图只是不存，不是图不够大）；后面没有了，说明这张图本来就只有这么大，用前面最后一个有文件的档的
    const fileOf = {} as Record<ImageSize, ImageSize>;
    let previous: ImageSize = "thumb";
    for (const [index, size] of IMAGE_SIZES.entries()) {
      if (own[size]) previous = size;
      fileOf[size] = own[size]
        ? size
        : (IMAGE_SIZES.slice(index + 1).find((later) => own[later]) ?? previous);
    }

    const variants = {} as Record<ImageSize, Buffer>;
    for (const size of IMAGE_SIZES) variants[size] = files[fileOf[size]];
    return { width, height, variants, fileOf };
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
 * 从一张存着的中图里压出卡片那一档。新上传的照片在 processImage 里就有了这一档；
 * 这里是给以前上传的照片补的（见 scripts/media-cards.mts）。
 */
export async function cardTier(medium: Buffer): Promise<Buffer> {
  return sharp(medium).resize(fit(SIZE_LIMITS.card)).webp({ quality: QUALITY.card }).toBuffer();
}

/** 一档自己的文件在存储里的路径：编号/尺寸.扩展名。给以前的图片补某一档的脚本也按它写文件。 */
export function tierKey(id: string, size: ImageSize): string {
  return `${id}/${size}.${WEBP.ext}`;
}

/**
 * 每一档在存储里的路径。没有自己文件的那一档，路径就是它借用的那一档的。
 */
export function storageKeys(
  id: string,
  image: ProcessedImage,
): Record<ImageSize, string> {
  const keys = {} as Record<ImageSize, string>;
  for (const size of IMAGE_SIZES) keys[size] = tierKey(id, image.fileOf[size]);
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
