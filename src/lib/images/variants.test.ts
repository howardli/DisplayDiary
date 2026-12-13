import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { IMAGE_SIZES, SIZE_LIMITS } from "./config.ts";
import { processImage } from "./pipeline.ts";
import { fitInside, srcCandidates, srcSet, variantDims, type StoredImage } from "./variants.ts";

// 用纯色图当素材，生成快，也不依赖仓库里的文件
const jpeg = (width: number, height: number) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#c04040"/></svg>`,
    ),
  )
    .jpeg()
    .toBuffer();

const dimsOf = async (data: Buffer) => {
  const { width, height } = await sharp(data).metadata();
  return { width: width ?? 0, height: height ?? 0 };
};

// 两个尺寸差不到一个像素就算一样：库里只记了一个宽高，再往回推时取整可能差一点
const closeTo = (actual: { width: number; height: number }, expected: { width: number; height: number }) => {
  expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(1);
};

describe("推出每一档的真实像素", () => {
  // 书封、CD、游戏盒、横幅、小图、长条、大照片（横着拍的和竖着拍的手机照片都比大图那一档还大）
  const sizes: [number, number][] = [
    [347, 500],
    [352, 570],
    [600, 600],
    [1127, 1500],
    [300, 200],
    [100, 500],
    [1280, 720],
    [2500, 1600],
    [200, 100],
    [4000, 3000],
    [3000, 4000],
  ];

  for (const [kind, name] of [["photo", "自己上传的照片"], ["cover", "目录里的封面"]] as const) {
    it(`和${name}存下来的文件一致`, async () => {
      for (const [width, height] of sizes) {
        const image = await processImage(await jpeg(width, height), { kind });
        // 库里记的是原图一档的宽高；原图用中图的文件时记的是中图的
        const stored: StoredImage = {
          width: image.width,
          height: image.height,
          originalIsMedium: image.fileOf.original === "medium",
          cardIsMedium: image.fileOf.card === "medium",
        };
        const derived = variantDims(stored);
        const label = `${width}x${height}`;

        // 没有自己文件的那一档交出来的就是它借的那一档（中图），推出来的像素也要和那一份对得上
        expect(derived.original, label).toEqual(
          image.fileOf.original === "original" ? { width: image.width, height: image.height } : derived.medium,
        );
        expect(derived.card, label).toEqual(
          image.fileOf.card === "card" ? fitInside(width, height, SIZE_LIMITS.card) : derived.medium,
        );
        for (const size of IMAGE_SIZES) {
          closeTo(await dimsOf(image.variants[size]), derived[size]);
        }
      }
    });
  }

  it("小图不会被放大", () => {
    expect(fitInside(200, 100, SIZE_LIMITS.medium)).toEqual({ width: 200, height: 100 });
    expect(fitInside(600, 600, SIZE_LIMITS.thumb)).toEqual({ width: 320, height: 320 });
    // 最小是一像素
    expect(fitInside(1, 3000, SIZE_LIMITS.thumb)).toEqual({ width: 1, height: 320 });
  });
});

describe("交给浏览器挑的几档", () => {
  it("描述符写的是真实宽度，从窄到宽", () => {
    const candidates = srcCandidates(
      { width: 3000, height: 2000, originalIsMedium: false, cardIsMedium: false },
      "abc",
    );
    expect(candidates.map((candidate) => candidate.width)).toEqual([320, 640, 1280, 3000]);
    expect(srcSet(candidates)).toBe(
      "/media/abc?size=thumb 320w, /media/abc?size=card 640w, /media/abc?size=medium 1280w, /media/abc?size=original 3000w",
    );
  });

  it("目录里的封面不存原图和卡片图：只列中图和缩略图，宽度按真实的写", () => {
    // 一张 347x500 的书封：中图就是来源上的大小，不是 1280
    const cover = srcCandidates({ width: 347, height: 500, originalIsMedium: true, cardIsMedium: true }, "abc");
    expect(cover.map(({ size, width }) => [size, width])).toEqual([
      ["thumb", 222],
      ["medium", 347],
    ]);
    // 一张 1600x900 的：中图缩到了 1280，中间没有别的档
    const wide = srcCandidates({ width: 1280, height: 720, originalIsMedium: true, cardIsMedium: true }, "abc");
    expect(wide.map(({ size, width }) => [size, width])).toEqual([
      ["thumb", 320],
      ["medium", 1280],
    ]);
    // 自己上传的一张 1000x800 的照片：卡片图和中图各有一份
    const photo = srcCandidates({ width: 1000, height: 800, originalIsMedium: true, cardIsMedium: false }, "abc");
    expect(photo.map(({ size, width }) => [size, width])).toEqual([
      ["thumb", 320],
      ["card", 640],
      ["medium", 1000],
    ]);
  });

  it("各档一样宽时只留一档，留中图", () => {
    // 比 320 还小的图：缩略图和中图一样大
    const small = srcCandidates({ width: 200, height: 100, originalIsMedium: true, cardIsMedium: true }, "abc");
    expect(small.map(({ size, width }) => [size, width])).toEqual([["medium", 200]]);
    // 以前自己传的一张小书封，单独存着原图：它和中图一样宽，像素一样多
    const uploaded = srcCandidates({ width: 347, height: 500, originalIsMedium: false, cardIsMedium: true }, "abc");
    expect(uploaded.map(({ size, width }) => [size, width])).toEqual([
      ["thumb", 222],
      ["medium", 347],
    ]);
    // 恰好 320 见方：四档全部一样宽
    const edge = srcCandidates({ width: 320, height: 320, originalIsMedium: false, cardIsMedium: true }, "abc");
    expect(edge.map(({ size, width }) => [size, width])).toEqual([["medium", 320]]);
  });
});
