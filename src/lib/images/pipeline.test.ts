import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IMAGE_SIZES, SIZE_LIMITS, type ImageSize } from "./config.ts";
import {
  cardTier,
  imageFiles,
  previewJpeg,
  processImage,
  storageKeys,
  UnsupportedImageError,
} from "./pipeline.ts";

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

const formatOf = async (data: Buffer) => (await sharp(data).metadata()).format;

// 文件里的一段一段（容器里带着的东西）：JPEG 的段和 WebP 的块，只列名字。元数据各占一段，
// 所以数一数输出里有哪几段，就知道有没有把元数据带出来。
const jpegSegments = (data: Buffer) => {
  const names: string[] = [];
  for (let offset = 2; offset + 4 < data.length; ) {
    if (data[offset] !== 0xff) break;
    const marker = data[offset + 1];
    names.push(`0x${marker.toString(16)}`);
    // SOS 之后是压缩数据，里面不再有段
    if (marker === 0xda) break;
    offset += 2 + data.readUInt16BE(offset + 2);
  }
  return names;
};

const webpChunks = (data: Buffer) => {
  const names: string[] = [];
  for (let offset = 12; offset + 8 <= data.length; ) {
    names.push(data.toString("ascii", offset, offset + 4));
    const length = data.readUInt32LE(offset + 4);
    offset += 8 + length + (length & 1);
  }
  return names;
};

const isWebp = (data: Buffer) =>
  data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";

// 读出正中间那一个点的颜色
const centerPixel = async (data: Buffer) => {
  const { data: raw, info } = await sharp(data).raw().toBuffer({ resolveWithObject: true });
  const offset = ((info.height >> 1) * info.width + (info.width >> 1)) * info.channels;
  return [...raw.subarray(offset, offset + info.channels)];
};

// 压缩带来的那一点误差不算数
const near = (actual: number, expected: number, tolerance = 3) =>
  Math.abs(actual - expected) <= tolerance;

const expectColour = (actual: number[], expected: number[], tolerance = 3) => {
  expect(actual.slice(0, 3)).toHaveLength(3);
  actual.slice(0, 3).forEach((value, i) => {
    expect(near(value, expected[i] as number, tolerance), `第 ${i} 个颜色通道`).toBe(true);
  });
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
      const { meta } = await dimensions(variant);
      expect(meta.exif).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
      expect(meta.iptc).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.icc).toBeUndefined();
    }
  });

  it("四档都是 WebP，大图的长边缩到各自的限度以内", async () => {
    // 竖着拍的手机照片，一千两百万像素
    const image = await processImage(await jpeg(3024, 4032));

    expect(image).toMatchObject({
      width: 1920,
      height: 2560,
      fileOf: { thumb: "thumb", card: "card", medium: "medium", original: "original" },
    });
    for (const variant of Object.values(image.variants)) expect(isWebp(variant)).toBe(true);
    for (const [size, height] of [
      ["original", SIZE_LIMITS.original],
      ["medium", SIZE_LIMITS.medium],
      ["card", SIZE_LIMITS.card],
      ["thumb", SIZE_LIMITS.thumb],
    ] as const) {
      expect(await dimensions(image.variants[size])).toMatchObject({ width: (height * 3) / 4, height });
    }
  });

  it("横着拍的也按长边缩", async () => {
    const image = await processImage(await jpeg(5000, 3000));

    expect(image).toMatchObject({ width: SIZE_LIMITS.original, height: 1536 });
    expect((await dimensions(image.variants.original)).width).toBe(SIZE_LIMITS.original);
  });

  // 每一行：素材的长边，和每一档用的是哪一档的文件。一张图不比上一档大时，这一档就不另存，用像素一样多的那一档的：
  // 长边不到 320 的只有缩略图；320 到 640 的多一张卡片图，中图和原图都用它的；640 到 1280 的再多一张中图，原图用它的；再大的四档都有
  const ALL = { thumb: "thumb", card: "card", medium: "medium", original: "original" } as const;
  for (const [edge, fileOf] of [
    [4032, ALL],
    [2000, ALL],
    [1281, ALL],
    [1280, { ...ALL, original: "medium" }],
    [1000, { ...ALL, original: "medium" }],
    [641, { ...ALL, original: "medium" }],
    [640, { thumb: "thumb", card: "card", medium: "card", original: "card" }],
    [321, { thumb: "thumb", card: "card", medium: "card", original: "card" }],
    [320, { thumb: "thumb", card: "thumb", medium: "thumb", original: "thumb" }],
  ] as const) {
    it(`长边 ${edge} 的照片`, async () => {
      const image = await processImage(await jpeg(edge, Math.round(edge / 2)));

      expect(image.fileOf).toEqual(fileOf);
      // 借用的那几档，交出来的就是被借那一档的同一份
      for (const size of IMAGE_SIZES) {
        expect(image.variants[size], size).toBe(image.variants[fileOf[size]]);
      }
      // 尺寸记的是最大那一档的
      let largest: ImageSize = "thumb";
      for (const size of IMAGE_SIZES) if (fileOf[size] === size) largest = size;
      expect(await dimensions(image.variants[largest])).toMatchObject({ width: image.width, height: image.height });
    });
  }

  it("不比上一档大的图也不会被放大", async () => {
    const image = await processImage(await jpeg(200, 100));

    expect(image).toMatchObject({
      width: 200,
      height: 100,
      fileOf: { thumb: "thumb", card: "thumb", medium: "thumb", original: "thumb" },
    });
    for (const variant of Object.values(image.variants)) {
      expect(await dimensions(variant)).toMatchObject({ width: 200, height: 100 });
    }
  });

  it("带透明通道的图每一档都带着透明通道", async () => {
    const input = await transparentPng(120, 80);
    const image = await processImage(input);
    const before = await centerPixel(input);

    expect(before).toHaveLength(4);
    for (const variant of Object.values(image.variants)) {
      const after = await centerPixel(variant);
      // 透明通道是不压的，一点不差；颜色压过，差个一两位
      expect(after).toHaveLength(4);
      expect(after[3]).toBe(before[3]);
      expect(after.slice(0, 3).every((value, i) => near(value, before[i]))).toBe(true);
    }
  });

  it("PNG 也转成 WebP，不再原样无损地存", async () => {
    const image = await processImage(await png(120, 80));

    expect(await formatOf(image.variants.original)).toBe("webp");
    expect((await dimensions(image.variants.original)).meta.hasAlpha).toBe(false);
  });

  it("WebP 也能处理", async () => {
    const input = await sharp(Buffer.from(svgRect(640, 480)))
      .webp()
      .toBuffer();

    const image = await processImage(input);

    expect(image).toMatchObject({ width: 640, height: 480 });
    expect(await formatOf(image.variants.original)).toBe("webp");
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

  it("存储路径的形式是“编号/尺寸.webp”，每一档写一个文件", async () => {
    const image = await processImage(await jpeg(3000, 2000));
    const keys = storageKeys("abc", image);

    expect(keys).toEqual({
      original: "abc/original.webp",
      medium: "abc/medium.webp",
      card: "abc/card.webp",
      thumb: "abc/thumb.webp",
    });
    expect(imageFiles(keys, image)).toEqual(
      IMAGE_SIZES.map((size) => [keys[size], image.variants[size]]),
    );
  });

  it("没有自己文件的那几档，存储路径接着用下面最近那一档的，文件也只写一份", async () => {
    // 长边 600：缩略图和卡片图各有一档，中图和原图都装得进卡片图
    const image = await processImage(await jpeg(600, 400));
    const keys = storageKeys("abc", image);

    expect(keys).toEqual({
      original: "abc/card.webp",
      medium: "abc/card.webp",
      card: "abc/card.webp",
      thumb: "abc/thumb.webp",
    });
    expect(imageFiles(keys, image).map(([key]) => key)).toEqual(["abc/thumb.webp", "abc/card.webp"]);
  });

  it("目录里的封面只留缩略图和中图：“原图”“卡片图”都用中图的文件，存储路径指的也是同一个文件", async () => {
    // 3000x2000 的图，中图缩到最长边 1280
    const image = await processImage(await jpeg(3000, 2000), { kind: "cover" });

    expect(image.fileOf).toEqual({ thumb: "thumb", card: "medium", medium: "medium", original: "medium" });
    expect(image.variants.card).toBe(image.variants.medium);
    expect(image.variants.original).toBe(image.variants.medium);
    expect(isWebp(image.variants.original)).toBe(true);
    // 尺寸记的也是中图的
    expect(image).toMatchObject({ width: 1280, height: 853 });

    const keys = storageKeys("abc", image);
    expect(keys).toEqual({
      original: "abc/medium.webp",
      medium: "abc/medium.webp",
      card: "abc/medium.webp",
      thumb: "abc/thumb.webp",
    });
    // 写文件时同一个路径只写一次
    expect(imageFiles(keys, image).map(([key]) => key)).toEqual(["abc/thumb.webp", "abc/medium.webp"]);
  });

  // 书封、游戏盒、横幅、小图、大图（中图缩到了 1280）
  for (const [width, height] of [[347, 500], [600, 900], [1000, 700], [1600, 900], [200, 300], [3000, 2000]] as const) {
    it(`封面 ${width}x${height}：缩略图和中图各一份，照它一直以来的做法转`, async () => {
      // 目录里的封面照它一直以来的样子存：缩略图（长边 320，质量 80）和中图（长边 1280，质量 82）各一份，图再小也是。
      // 这两样没跟着上传照片的改动变过
      const input = await jpeg(width, height);
      const cover = await processImage(input, { kind: "cover" });
      const fit = (limit: number) => ({ width: limit, height: limit, fit: "inside" as const, withoutEnlargement: true });

      expect(cover.fileOf).toEqual({ thumb: "thumb", card: "medium", medium: "medium", original: "medium" });
      expect(cover.variants.thumb.equals(await sharp(input).rotate().resize(fit(SIZE_LIMITS.thumb)).webp({ quality: 80 }).toBuffer())).toBe(true);
      expect(cover.variants.medium.equals(await sharp(input).rotate().resize(fit(SIZE_LIMITS.medium)).webp({ quality: 82 }).toBuffer())).toBe(true);
      // 记的是中图的尺寸
      const medium = await dimensions(cover.variants.medium);
      expect(cover).toMatchObject({ width: medium.width, height: medium.height });
    });
  }
});

describe("给以前上传的照片补卡片那一档", () => {
  const mediumOf = async (width: number, height: number) => (await processImage(await jpeg(width, height))).variants;

  it("从中图里压出来，长边不超过 640；中图本来就不大的原样转", async () => {
    const { medium } = await mediumOf(3000, 2000);

    const card = await cardTier(medium);
    expect(await formatOf(card)).toBe("webp");
    expect(await dimensions(card)).toMatchObject({ width: SIZE_LIMITS.card, height: 426 });

    const small = await cardTier((await mediumOf(500, 400)).medium);
    expect(await dimensions(small)).toMatchObject({ width: 500, height: 400 });
  });

  it("和存进来的那一档一样大、颜色一样", async () => {
    const { card, medium } = await mediumOf(3000, 2000);

    const again = await cardTier(medium);

    // 它是从中图（已经缩过一次、四舍五入过）再缩的，高宽可能差一个像素
    const expected = await dimensions(card);
    const actual = await dimensions(again);
    expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(1);
    expectColour(await centerPixel(again), await centerPixel(card), 2);
  });
});

describe("照片里的元数据都去掉了", () => {
  // 一个只在元数据里出现过的名字：输出里还能找到它，就是带出来了。EXIF 和 JPEG 的注释里只写得下 ASCII，所以用英文
  const OWNER = "hao.li private album";
  const CITY = "上海";
  const exif = {
    IFD0: { Make: "Apple", Model: "iPhone 15 Pro", HostComputer: OWNER },
    IFD2: { DateTimeOriginal: "2026:12:13 09:58:21", ExposureTime: "1/120" },
    // 定位
    IFD3: {
      GPSLatitudeRef: "N",
      GPSLatitude: "31/1 14/1 2304/100",
      GPSLongitudeRef: "E",
      GPSLongitude: "121/1 28/1 4800/100",
    },
  };
  const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"><photoshop:Credit>${OWNER}</photoshop:Credit></rdf:Description></rdf:RDF></x:xmpmeta>`;
  // EXIF、XMP 和 Display P3 的配置文件都带上
  const tagged = (source: Sharp) => source.withExif(exif).withXmp(xmp).withIccProfile("p3");

  // JPEG 里另外两段元数据：APP13（Photoshop 的，装着 IPTC）和注释。sharp 没有写它们的方法，手工拼进去
  const withExtraSegments = (data: Buffer) => {
    const segment = (marker: number, ...parts: Buffer[]) => {
      const body = Buffer.concat(parts);
      const head = Buffer.alloc(4);
      head[0] = 0xff;
      head[1] = marker;
      head.writeUInt16BE(body.length + 2, 2);
      return Buffer.concat([head, body]);
    };
    // Photoshop 的一个资源块（8BIM）：编号 0x0404 是 IPTC，接着是空的名字、数据的长度、数据
    const iptc = Buffer.from(CITY, "utf8");
    const resource = Buffer.concat([
      Buffer.from("8BIM", "latin1"),
      Buffer.from([0x04, 0x04, 0, 0]),
      Buffer.alloc(4),
      iptc,
    ]);
    resource.writeUInt32BE(iptc.length, 8);
    return Buffer.concat([
      data.subarray(0, 2),
      segment(0xed, Buffer.from("Photoshop 3.0\0"), resource),
      segment(0xfe, Buffer.from(OWNER, "latin1")),
      data.subarray(2),
    ]);
  };

  const rect = Buffer.from(svgRect(160, 100));
  const inputs = {
    jpeg: async () => withExtraSegments(await tagged(sharp(rect)).jpeg().toBuffer()),
    png: async () => tagged(sharp(rect)).png().toBuffer(),
    webp: async () => tagged(sharp(rect)).webp().toBuffer(),
  };
  // 素材的元数据里写着的那几串字，哪一串出现在输出里都不行
  const traces = [OWNER, CITY, "iPhone 15 Pro", "ICC_PROFILE", "ns.adobe.com/xap", "Photoshop 3.0"];

  for (const [format, make] of Object.entries(inputs)) {
    it(`${format.toUpperCase()} 里的 EXIF、定位、XMP、IPTC、注释、配置文件都不会带到输出里`, async () => {
      const input = await make();
      // 素材自己带着元数据，不然这个测试什么也没测
      const meta = await sharp(input).metadata();
      expect(meta.exif?.includes("iPhone 15 Pro")).toBe(true);
      expect(meta.icc).toBeDefined();
      expect(meta.xmp).toBeDefined();
      if (format === "jpeg") {
        // APP1（EXIF、XMP）、APP2（配置文件）、APP13（IPTC）、注释都在，里面写着那几串字
        expect(jpegSegments(input)).toEqual(expect.arrayContaining(["0xe1", "0xe2", "0xed", "0xfe"]));
        for (const trace of traces) expect(input.includes(trace), `素材里缺 ${trace}`).toBe(true);
      }

      const image = await processImage(input);
      for (const [size, variant] of Object.entries(image.variants)) {
        // WebP 的块：只有图像本身（VP8 ），有透明通道时多出 VP8X 和 ALPH；元数据各占一块（EXIF、XMP、ICCP）
        expect(webpChunks(variant), size).toEqual(["VP8 "]);
        for (const trace of traces) expect(variant.includes(trace), `${size}：${trace}`).toBe(false);
      }
    });
  }

  // 一种不靠近三原色的颜色，换算前后数值差得远：(40,160,200) 按 Display P3 存是 (80,158,196)，
  // 不换算只是把配置文件丢掉，留下来的就是后面这组数
  const PROBE = [40, 160, 200];

  it.each(["jpeg", "png", "webp"] as const)(
    "%s 里带着配置文件的（iPhone 的 Display P3）先换算到 sRGB 再去掉，颜色不变",
    async (format) => {
      const input = await sharp(Buffer.from(svgRect(64, 64).replace("#c04040", "rgb(40,160,200)")))
        .withIccProfile("p3")
        [format]()
        .toBuffer();
      expect((await sharp(input).metadata()).icc).toBeDefined();

      const image = await processImage(input);
      for (const [size, variant] of Object.entries(image.variants)) {
        expectColour(await centerPixel(variant), PROBE, 5);
        expect((await dimensions(variant)).meta.icc, size).toBeUndefined();
      }
    },
  );
});

describe("给聊天软件的预览卡片用的 JPEG", () => {
  it("是一张不带元数据的 JPEG，尺寸和给它的图一样", async () => {
    const { variants } = await processImage(await jpeg(600, 400));
    const preview = await previewJpeg(variants.medium);

    expect(await formatOf(preview)).toBe("jpeg");
    // 元数据放在 APPn（0xe0 起的那一些）和注释里，一个都不能有
    const markers = jpegSegments(preview).map(Number);
    expect(markers.filter((marker) => (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)).toEqual([]);
    expect(markers.length).toBeGreaterThan(0);
    expect(await dimensions(preview)).toMatchObject({ width: 600, height: 400 });
  });

  it("透明的地方垫成白色", async () => {
    const input = await transparentPng(120, 80);
    const [r, g, b, alpha] = await centerPixel(input);
    const { variants } = await processImage(input);

    const pixel = await centerPixel(await previewJpeg(variants.medium));

    // 半透明的颜色垫在白色上：按透明度在原来的颜色和白色之间取
    expect(pixel).toHaveLength(3);
    const onWhite = [r, g, b].map((value) => (value * alpha + 255 * (255 - alpha)) / 255);
    expect(pixel.every((value, i) => near(value, onWhite[i]))).toBe(true);
  });
});

describe("HEIC", () => {
  it("文件头声明超过 2 亿像素的，在解码前就被拒绝", async () => {
    const box = (type: string, body: Buffer) => {
      const header = Buffer.alloc(8);
      header.writeUInt32BE(8 + body.length, 0);
      header.write(type, 4, "ascii");
      return Buffer.concat([header, body]);
    };
    // 只拼文件头：meta → iprp → ipco → ispe，里面没有图像数据
    const ispe = Buffer.alloc(12);
    ispe.writeUInt32BE(20000, 4);
    ispe.writeUInt32BE(20000, 8);
    const heic = Buffer.concat([
      box("ftyp", Buffer.concat([Buffer.from("heic"), Buffer.alloc(4)])),
      // meta 是 FullBox，正文前带 4 字节 version+flags
      box("meta", Buffer.concat([Buffer.alloc(4), box("iprp", box("ipco", box("ispe", ispe)))])),
    ]);

    // 拒绝它的是读文件头的那一步（heic.ts），不是解码器：这个文件里根本没有图像数据
    await expect(processImage(heic)).rejects.toMatchObject({
      name: "UnsupportedImageError",
      cause: { name: "HeicError", message: "图片尺寸超过限制" },
    });
  });
});
