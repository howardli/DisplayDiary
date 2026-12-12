import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SIZE_LIMITS } from "./config.ts";
import {
  assertHeicPixelsWithinLimit,
  imageFiles,
  isHeic,
  processImage,
  storageKeys,
  UnsupportedImageError,
} from "./pipeline.ts";

const run = promisify(execFile);

// 用纯色图当测试素材，生成快，也不依赖仓库里的文件。
const svgRect = (width: number, height: number, opacity = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#c04040" fill-opacity="${opacity}"/></svg>`;

const jpeg = (width: number, height: number) =>
  sharp(Buffer.from(svgRect(width, height))).jpeg().toBuffer();

const png = (width: number, height: number) =>
  sharp(Buffer.from(svgRect(width, height))).png().toBuffer();

// 整张图都是半透明的
const transparentPng = (width: number, height: number) =>
  sharp(Buffer.from(svgRect(width, height, 0.5))).png().toBuffer();

const dimensions = async (data: Buffer) => {
  const meta = await sharp(data).metadata();
  return { width: meta.width, height: meta.height, meta };
};

// 竖着拿手机拍的照片：像素是横的，靠 EXIF 标记说要顺时针转 90 度。
const portraitPhonePhoto = async () =>
  sharp(Buffer.from(svgRect(400, 200)))
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();

describe("图片转码", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "display-diary-images-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("按拍摄方向摆正，并且不保留任何元数据", async () => {
    const image = await processImage(await portraitPhonePhoto());

    expect(image.width).toBe(200);
    expect(image.height).toBe(400);
    for (const variant of Object.values(image.variants)) {
      const { meta } = await dimensions(variant.data);
      expect(meta.exif, variant.mime).toBeUndefined();
      expect(meta.orientation, variant.mime).toBeUndefined();
      expect(meta.icc, variant.mime).toBeUndefined();
    }
  });

  it("生成缩略图、中图、原图三档", async () => {
    const image = await processImage(await jpeg(3000, 2000));

    expect(image).toMatchObject({
      width: 3000,
      height: 2000,
      variants: {
        thumb: { mime: "image/webp", ext: "webp" },
        medium: { mime: "image/webp", ext: "webp" },
        original: { mime: "image/jpeg", ext: "jpg" },
      },
    });
    const thumb = await dimensions(image.variants.thumb.data);
    expect(thumb.width).toBe(SIZE_LIMITS.thumb);
    const medium = await dimensions(image.variants.medium.data);
    expect(medium.width).toBe(SIZE_LIMITS.medium);
    const original = await dimensions(image.variants.original.data);
    expect(original.width).toBe(3000);
  });

  it("长边超过 4096 的原图会缩小到 4096", async () => {
    const image = await processImage(await jpeg(5000, 3000));

    expect(image.width).toBe(SIZE_LIMITS.original);
    expect(image.height).toBe(2458);
    const original = await dimensions(image.variants.original.data);
    expect(original.width).toBe(SIZE_LIMITS.original);
  });

  it("小图不会被放大", async () => {
    const image = await processImage(await jpeg(200, 100));

    expect(image).toMatchObject({ width: 200, height: 100 });
    expect(await dimensions(image.variants.thumb.data)).toMatchObject({
      width: 200,
      height: 100,
    });
    expect(await dimensions(image.variants.medium.data)).toMatchObject({
      width: 200,
      height: 100,
    });
  });

  it("带透明通道的图，原图保持 PNG 并保留透明", async () => {
    const image = await processImage(await transparentPng(120, 80));

    expect(image.variants.original.mime).toBe("image/png");
    const { meta } = await dimensions(image.variants.original.data);
    expect(meta.hasAlpha).toBe(true);
    expect(meta.format).toBe("png");
  });

  it("不透明的 PNG 原图也保持 PNG，不做有损压缩", async () => {
    const image = await processImage(await png(120, 80));

    expect(image.variants.original).toMatchObject({
      mime: "image/png",
      ext: "png",
    });
  });

  it("WebP 也能处理，原图保持 WebP", async () => {
    const input = await sharp(Buffer.from(svgRect(640, 480)))
      .webp()
      .toBuffer();

    const image = await processImage(input);

    expect(image).toMatchObject({ width: 640, height: 480 });
    expect(image.variants.original).toMatchObject({
      mime: "image/webp",
      ext: "webp",
    });
  });

  it("不是图片、或者已经损坏的文件会被拒绝", async () => {
    const junk = Buffer.from("这不是一张图片，只是一段文字。");

    await expect(processImage(junk)).rejects.toBeInstanceOf(UnsupportedImageError);

    const truncated = (await jpeg(300, 200)).subarray(0, 60);
    await expect(processImage(truncated)).rejects.toBeInstanceOf(
      UnsupportedImageError,
    );

    // 声称是 JPEG，内容却对不上
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), junk]);
    await expect(processImage(fake)).rejects.toBeInstanceOf(UnsupportedImageError);
  });

  it("存储路径的形式是“编号/尺寸.扩展名”", async () => {
    const image = await processImage(await jpeg(100, 100));

    expect(storageKeys("abc", image)).toEqual({
      original: "abc/original.jpg",
      medium: "abc/medium.webp",
      thumb: "abc/thumb.webp",
    });
  });

  it("不保留原图时只留中图和缩略图：“原图”就是中图，存储路径指的也是同一个文件", async () => {
    // 3000x2000 的图，中图缩到最长边 1280
    const image = await processImage(await jpeg(3000, 2000), { keepOriginal: false });

    expect(image.originalIsMedium).toBe(true);
    expect(image.variants.original).toBe(image.variants.medium);
    expect(image.variants.original.mime).toBe("image/webp");
    // 尺寸记的也是中图的
    expect(image).toMatchObject({ width: 1280, height: 853 });
    expect((await dimensions(image.variants.medium.data)).meta.format).toBe("webp");

    const keys = storageKeys("abc", image);
    expect(keys).toEqual({
      original: "abc/medium.webp",
      medium: "abc/medium.webp",
      thumb: "abc/thumb.webp",
    });
    // 写文件时同一个路径只写一次
    expect(imageFiles(keys, image).map(([key]) => key)).toEqual([
      "abc/thumb.webp",
      "abc/medium.webp",
    ]);
  });
});

describe("识别 HEIC", () => {
  it("按文件开头的品牌判断", () => {
    const header = (brand: string) =>
      Buffer.concat([
        Buffer.from([0, 0, 0, 0x18]),
        Buffer.from("ftyp"),
        Buffer.from(brand),
        Buffer.alloc(8),
      ]);

    for (const brand of ["heic", "heix", "hevc", "mif1", "msf1"]) {
      expect(isHeic(header(brand)), brand).toBe(true);
    }
    expect(isHeic(header("mp42"))).toBe(false);
    expect(isHeic(header("avis"))).toBe(false);
    expect(isHeic(Buffer.alloc(4))).toBe(false);
    expect(isHeic(Buffer.from("写点中文，长度超过十二个字节"))).toBe(false);
  });

  it("文件头声明超过 2 亿像素的 HEIC 在解码前就被拒绝", async () => {
    const box = (type: string, body: Buffer) => {
      const header = Buffer.alloc(8);
      header.writeUInt32BE(8 + body.length, 0);
      header.write(type, 4, "ascii");
      return Buffer.concat([header, body]);
    };
    const ispe = (width: number, height: number) => {
      const body = Buffer.alloc(12);
      body.writeUInt32BE(width, 4);
      body.writeUInt32BE(height, 8);
      return box("ispe", body);
    };
    const heicWithDims = (width: number, height: number) => {
      const ftyp = box("ftyp", Buffer.concat([Buffer.from("heic"), Buffer.alloc(4)]));
      const ipco = box("ipco", ispe(width, height));
      const iprp = box("iprp", ipco);
      // meta 是 FullBox，正文前带 4 字节 version+flags
      const meta = box("meta", Buffer.concat([Buffer.alloc(4), iprp]));
      return Buffer.concat([ftyp, meta]);
    };

    expect(() => assertHeicPixelsWithinLimit(heicWithDims(4000, 3000))).not.toThrow();
    expect(() => assertHeicPixelsWithinLimit(heicWithDims(20000, 20000))).toThrow(
      UnsupportedImageError,
    );
    await expect(processImage(heicWithDims(20000, 20000))).rejects.toBeInstanceOf(
      UnsupportedImageError,
    );
  });
});

describe("iPhone 的 HEIC 照片", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "display-diary-heic-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  // 只有 macOS 自带 sips 能把图片转成 HEIC，其他系统上跳过。
  const heicSupported = process.platform === "darwin";

  it.skipIf(!heicSupported)("能解码，并且按拍摄方向摆正", async () => {
    const source = path.join(dir, "source.jpg");
    const heic = path.join(dir, "photo.heic");
    // 写文件时要带上方向标记，否则 sips 转出来的 HEIC 里没有旋转信息
    await sharp(Buffer.from(svgRect(400, 200)))
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(source);
    await run("sips", ["-s", "format", "heic", source, "--out", heic]);
    const input = await readFile(heic);

    expect(isHeic(input)).toBe(true);

    const image = await processImage(input);

    // 素材是 400x200 的横图，标记了要转成竖的
    expect(image.width).toBe(200);
    expect(image.height).toBe(400);
    expect(image.variants.original.mime).toBe("image/jpeg");
    const thumb = await dimensions(image.variants.thumb.data);
    expect(thumb).toMatchObject({ width: 160, height: 320 });
    expect(thumb.meta.format).toBe("webp");
  });

  it.skipIf(!heicSupported)("像素内容和原来的照片一致", async () => {
    const source = path.join(dir, "source.jpg");
    const heic = path.join(dir, "photo.heic");
    await sharp(await jpeg(300, 200)).toFile(source);
    await run("sips", ["-s", "format", "heic", source, "--out", heic]);

    const image = await processImage(await readFile(heic));
    const { data, info } = await sharp(image.variants.original.data)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const offset = (10 * info.width + 10) * info.channels;

    // 原图是 #c04040 的纯色，HEVC 有损压缩后会有一点偏差
    const tolerance = 12;
    expect(data[offset]).toBeGreaterThan(0xc0 - tolerance);
    expect(data[offset + 1]).toBeLessThan(0x40 + tolerance);
    expect(data[offset + 2]).toBeLessThan(0x40 + tolerance);
  });
});
