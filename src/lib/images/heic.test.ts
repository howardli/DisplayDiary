import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import decodeHeic from "heic-decode";
import sharp, { type Sharp } from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { processImage } from "./pipeline.ts";
import {
  assertHeicPixelsWithinLimit,
  HeicError,
  heicColour,
  iccGamut,
  isHeic,
  isWideGamut,
  p3ToSrgb,
} from "./heic.ts";

const run = promisify(execFile);

// ---------- 拼一个 HEIC 文件的壳 ----------

const box = (type: string, ...body: Buffer[]) => {
  const data = Buffer.concat(body);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + data.length);
  head.write(type, 4, "ascii");
  return Buffer.concat([head, data]);
};

const u16 = (value: number) => {
  const data = Buffer.alloc(2);
  data.writeUInt16BE(value);
  return data;
};

const ftyp = box("ftyp", Buffer.from("heic"), Buffer.alloc(4));
// 一个文件最起码的样子：meta 里是各个条目的属性（iprp → ipco），属性一样一个盒
const heic = (...properties: Buffer[]) =>
  Buffer.concat([ftyp, box("meta", Buffer.alloc(4), box("iprp", box("ipco", ...properties)))]);
const ispe = (width: number, height: number) => {
  const body = Buffer.alloc(12);
  body.writeUInt32BE(width, 4);
  body.writeUInt32BE(height, 8);
  return box("ispe", body);
};
// nclx 标记：三原色、传递特性、矩阵系数各 2 字节，最后一个字节的最高位是“是不是全范围”
const nclx = (primaries: number, transfer: number) =>
  box("colr", Buffer.from("nclx"), u16(primaries), u16(transfer), u16(6), Buffer.from([0x80]));
const prof = (icc: Buffer) => box("colr", Buffer.from("prof"), icc);

// ---------- 拼一个最小的 ICC 配置文件 ----------

const P3_D50 = [
  [0.5151, 0.2653, 0.1241],
  [0.292, 0.691, 0.0449],
  [0.1571, 0.0662, 0.7841],
];
const SRGB_D50 = [
  [0.4361, 0.2225, 0.0139],
  [0.3851, 0.7169, 0.0971],
  [0.1431, 0.0606, 0.7141],
];
// sRGB 的那一条分段曲线（parametricCurveType 的第 3 种，后面跟着 7 个参数）
const srgbCurve = () => {
  const tag = Buffer.alloc(40);
  tag.write("para", 0, "ascii");
  tag.writeUInt16BE(3, 8);
  tag.writeInt32BE(2.4 * 65536, 12);
  return tag;
};
// 一条纯伽马曲线（curveType 只有一项时它就是伽马，按 8.8 定点记）
const gamma = (value: number) => {
  const tag = Buffer.alloc(14);
  tag.write("curv", 0, "ascii");
  tag.writeUInt32BE(1, 8);
  tag.writeUInt16BE(Math.round(value * 256), 12);
  return tag;
};
// 另一种参数曲线，不是 sRGB 的那一条
const hdrCurve = () => {
  const tag = Buffer.alloc(16);
  tag.write("para", 0, "ascii");
  tag.writeUInt16BE(4, 8);
  return tag;
};

const icc = (primaries: number[][], curve: Buffer) => {
  const xyz = ([x, y, z]: number[]) => {
    const tag = Buffer.alloc(20);
    tag.writeInt32BE(Math.round(x * 65536), 8);
    tag.writeInt32BE(Math.round(y * 65536), 12);
    tag.writeInt32BE(Math.round(z * 65536), 16);
    return tag;
  };
  const tags = [
    ["rXYZ", xyz(primaries[0])],
    ["gXYZ", xyz(primaries[1])],
    ["bXYZ", xyz(primaries[2])],
    ["rTRC", curve],
  ] as const;
  const table = Buffer.alloc(4 + tags.length * 12);
  table.writeUInt32BE(tags.length);
  let offset = 128 + table.length;
  tags.forEach(([name, data], i) => {
    table.write(name, 4 + i * 12, "ascii");
    table.writeUInt32BE(offset, 8 + i * 12);
    table.writeUInt32BE(data.length, 12 + i * 12);
    offset += data.length;
  });
  const header = Buffer.alloc(128);
  header.writeUInt32BE(offset, 0);
  return Buffer.concat([header, table, ...tags.map(([, data]) => data)]);
};

describe("认 HEIC", () => {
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

  it("文件头声明超过像素上限的在解码前就拒绝", () => {
    const LIMIT = 200_000_000;
    expect(() => assertHeicPixelsWithinLimit(heic(ispe(4000, 3000)), LIMIT)).not.toThrow();
    expect(() => assertHeicPixelsWithinLimit(heic(ispe(20000, 20000)), LIMIT)).toThrow(HeicError);
    // 声明是 0 的也不合格
    expect(() => assertHeicPixelsWithinLimit(heic(ispe(0, 100)), LIMIT)).toThrow(HeicError);
    // 一个盒都没有、或者根本不是这种格式的，什么都不说
    expect(() => assertHeicPixelsWithinLimit(Buffer.from("随便一段文字"), LIMIT)).not.toThrow();
  });
});

describe("读 HEIC 里的颜色说明", () => {
  it("嵌着的配置文件和 nclx 标记都读出来", () => {
    const profile = icc(P3_D50, srgbCurve());
    const { icc: embedded, primaries, transfer } = heicColour(
      heic(ispe(400, 300), nclx(12, 13), prof(profile)),
    );

    expect(primaries).toBe(12);
    expect(transfer).toBe(13);
    expect(embedded?.equals(profile)).toBe(true);
  });

  it("都没有时都是空的；文件被截断时，读到伸到头外面的那个盒就停", () => {
    const none = { icc: null, primaries: null, transfer: null };
    expect(heicColour(heic(ispe(400, 300)))).toEqual(none);
    // 配置文件的后半截没了：外面装着它的盒也跟着伸到头外面，读到它就停，不把剩下的一半当成一段配置文件
    const withProfile = heic(ispe(400, 300), prof(icc(P3_D50, srgbCurve())));
    expect(heicColour(withProfile.subarray(0, withProfile.length - 40))).toEqual(none);
  });
});

describe("认 ICC 配置文件说的是哪一组三原色", () => {
  it("sRGB 和 Display P3 的两种写法都认得，别的认不出来", () => {
    expect(iccGamut(icc(SRGB_D50, srgbCurve()))).toBe("srgb");
    expect(iccGamut(icc(SRGB_D50, gamma(2.2)))).toBe("srgb");
    expect(iccGamut(icc(P3_D50, srgbCurve()))).toBe("p3");
    // 照 D65 原样记的那一种
    expect(iccGamut(icc([[0.5151, 0.2412, 0], [0.292, 0.691, 0.0449], [0.1571, 0.0662, 0.7841]], srgbCurve()))).toBe("p3");
    // 传递曲线不是普普通通的 SDR 曲线的（HDR、线性）不认
    expect(iccGamut(icc(P3_D50, hdrCurve()))).toBe("unknown");
    expect(iccGamut(icc(P3_D50, gamma(1)))).toBe("unknown");
    // 别的三原色（Adobe RGB）不认
    expect(iccGamut(icc([[0.6097, 0.3111, 0.0195], [0.2052, 0.6257, 0.0609], [0.1492, 0.0632, 0.7446]], srgbCurve()))).toBe("unknown");
    expect(iccGamut(Buffer.from("不是配置文件"))).toBe("unknown");
    expect(iccGamut(Buffer.alloc(140))).toBe("unknown");
  });

  it("sharp 自带的两份配置文件", async () => {
    const blank = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
    const profileOf = async (name: string) =>
      (await sharp(await sharp(blank).withIccProfile(name).png().toBuffer()).metadata()).icc ?? Buffer.alloc(0);
    expect(iccGamut(await profileOf("srgb"))).toBe("srgb");
    expect(iccGamut(await profileOf("p3"))).toBe("p3");
  });
});

describe("要不要换算到 sRGB", () => {
  const wide: Parameters<typeof isWideGamut>[0] = { icc: null, primaries: 12, transfer: 13 };

  it("嵌着配置文件的以它为准", async () => {
    // sharp 自带的两份配置文件：取出它们的字节
    const blank = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
    const profileOf = async (name: string) =>
      (await sharp(await sharp(blank).withIccProfile(name).png().toBuffer()).metadata()).icc ?? Buffer.alloc(0);

    // nclx 说着 sRGB，配置文件是 Display P3：换
    expect(isWideGamut({ ...wide, icc: await profileOf("p3"), primaries: 1 })).toBe(true);
    // nclx 说着 P3，配置文件是 sRGB、或者认不出来：不换
    expect(isWideGamut({ ...wide, icc: await profileOf("srgb") })).toBe(false);
    expect(isWideGamut({ ...wide, icc: Buffer.from("一段不是配置文件的文字") })).toBe(false);
  });

  it("没有配置文件的看 nclx 标记", () => {
    for (const [primaries, transfer, expected] of [
      [12, 13, true],
      [9, 14, true],
      [12, 2, true],
      [12, 16, false],
      [12, 18, false],
      [12, 8, false],
      [1, 13, false],
      [2, 2, false],
    ] as const) {
      expect(isWideGamut({ icc: null, primaries, transfer }), `${primaries}/${transfer}`).toBe(expected);
    }
    expect(isWideGamut({ icc: null, primaries: null, transfer: null })).toBe(false);
  });
});

// 把 PNG 里嵌着配置文件的那一段（iCCP）去掉。像素一个不动，只是读到它的人不再知道它是什么颜色空间
const withoutProfile = (png: Buffer) => {
  const parts: Buffer[] = [png.subarray(0, 8)];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString("ascii", at + 4, at + 8) !== "iCCP") parts.push(png.subarray(at, at + 12 + length));
    at += 12 + length;
  }
  return Buffer.concat(parts);
};

describe("Display P3 换算到 sRGB", () => {
  const convert = (rgba: number[]) => {
    const pixel = Buffer.from(rgba);
    p3ToSrgb(pixel);
    return [...pixel];
  };
  // P3 那边的数值已经是四舍五入成整数的，换回去差三四个色阶以内都算对
  const closeTo = (actual: number[], expected: number[]) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((value, i) => {
      expect(Math.abs(value - (expected[i] as number)), `第 ${i} 个`).toBeLessThanOrEqual(3);
    });
  };

  it("sRGB 的红、绿、蓝在 P3 里的数值换回去", () => {
    closeTo(convert([234, 51, 35, 255]), [255, 0, 0, 255]);
    closeTo(convert([117, 251, 76, 200]), [0, 255, 0, 200]);
    closeTo(convert([0, 0, 246, 255]), [0, 0, 255, 255]);
    // P3 的纯红比 sRGB 的还红，放不进 sRGB：截到边上。透明通道不动
    closeTo(convert([255, 0, 0, 77]), [255, 0, 0, 77]);
    expect(convert([255, 0, 0, 77])[3]).toBe(77);
  });

  it("灰的不变", () => {
    const ramp = Buffer.alloc(16 * 4);
    for (const [i, value] of [0, 17, 34, 51, 68, 85, 102, 119, 136, 153, 170, 187, 204, 221, 238, 255].entries()) {
      ramp[i * 4] = ramp[i * 4 + 1] = ramp[i * 4 + 2] = value;
      ramp[i * 4 + 3] = 255;
    }
    const before = Buffer.from(ramp);
    p3ToSrgb(ramp);
    expect([...ramp]).toEqual([...before]);
  });

  it("和 sharp 自带的换算（lcms）对得上", async () => {
    // 一片随机的颜色，按 sRGB 写、按 P3 存进 PNG；把配置文件那一块去掉，读出来的就是文件里的 P3 数值
    const width = 48, height = 8;
    const srgb = Buffer.alloc(width * height * 3);
    let seed = 7;
    const next = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < srgb.length; i++) srgb[i] = Math.floor(next() * 256);
    const tagged = await sharp(srgb, { raw: { width, height, channels: 3 } }).withIccProfile("p3").png().toBuffer();
    const p3 = (await sharp(withoutProfile(tagged)).raw().toBuffer({ resolveWithObject: true })).data;
    // 让 sharp 自己把这一片 P3 换到 sRGB，当作基准
    const lcms = (await sharp(await sharp(tagged).png({ compressionLevel: 1 }).toBuffer()).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data;
    const mine = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      mine[i * 4] = p3[i * 3];
      mine[i * 4 + 1] = p3[i * 3 + 1];
      mine[i * 4 + 2] = p3[i * 3 + 2];
      mine[i * 4 + 3] = 255;
    }
    p3ToSrgb(mine);

    // 贴近色域边缘的颜色，两种算法截边的办法差一点，最多差 4
    for (let i = 0; i < width * height; i++) {
      for (const channel of [0, 1, 2]) {
        expect(Math.abs(mine[i * 4 + channel] - lcms[i * 3 + channel]), `第 ${i} 个颜色`).toBeLessThanOrEqual(4);
      }
    }
  });
});


// 以下用的是真机器上转出来的 HEIC：只有 macOS 自带的 sips 能把别的格式转成 HEIC。
describe("真机器上转出来的 HEIC", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "display-diary-heic-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const heicSupported = process.platform === "darwin";

  const toHeic = async (source: Buffer, ext: string) => {
    const from = path.join(dir, `source.${ext}`);
    const target = path.join(dir, "image.heic");
    await writeFile(from, source);
    await run("sips", ["-s", "format", "heic", from, "--out", target]);
    return readFile(target);
  };

  const toHeicFromPng = async (image: Sharp) => toHeic(await image.png().toBuffer(), "png");

  // 一种不靠近三原色的颜色。它按 Display P3 存下来是 (80,158,196)；反过来，要是把 sRGB 的数值 (40,160,200)
  // 当成 P3 换一遍，会变成 (0,163,204)。所以只有“该换的换了、不该换的没换”，读回来的才是原来这一组
  const PROBE = [40, 160, 200];
  const probe = () =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="100%" height="100%" fill="rgb(${PROBE.join(",")})"/></svg>`,
    );

  // 读出一张 60x60 的图正中间那一个点。给它的可以是没有透明通道的
  const centerPixel = async (data: Buffer, width = 60, height = 60) => {
    const { data: raw, info } = await sharp(data).raw().toBuffer({ resolveWithObject: true });
    const offset = ((height >> 1) * width + (width >> 1)) * info.channels;
    return [...raw.subarray(offset, offset + info.channels)];
  };

  // HEVC 是有损压缩，转一圈回来每个通道差十来个色阶以内都算没变
  const expectColour = (actual: number[], expected: number[], label = "") => {
    expect(actual.slice(0, 3)).toHaveLength(3);
    actual.slice(0, 3).forEach((value, i) => {
      expect(Math.abs(value - (expected[i] as number)), `${label}第 ${i} 个颜色通道`).toBeLessThanOrEqual(12);
    });
  };

  // 把 nclx 里的编号改成“三原色 12（Display P3）、传递特性 13（sRGB 的那条曲线）”。只改这四个字节，不动别的
  const markedAsP3 = (heic: Buffer) => {
    const at = heic.indexOf("colrnclx") - 4;
    expect(at).toBeGreaterThan(0);
    const marked = Buffer.from(heic);
    marked.writeUInt16BE(12, at + 12);
    marked.writeUInt16BE(13, at + 14);
    return marked;
  };

  it.skipIf(!heicSupported)("能解码，并且按拍摄方向摆正", async () => {
    // 写文件时要带上方向标记，否则 sips 转出来的 HEIC 里没有旋转信息
    const photo = await sharp(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="100%" height="100%" fill="#c04040"/></svg>'),
    )
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const input = await toHeic(photo, "jpg");

    expect(isHeic(input)).toBe(true);

    const image = await processImage(input);

    // 素材是 400x200 的横图，标记了要转成竖的。长边 400：卡片图原样存一份，中图和原图都装得进它
    expect(image).toMatchObject({
      width: 200,
      height: 400,
      fileOf: { thumb: "thumb", card: "card", medium: "card", original: "card" },
    });
    for (const [size, variant] of Object.entries(image.variants)) {
      expect((await sharp(variant).metadata()).format, size).toBe("webp");
    }
    // 缩略图缩成长边 320
    expect(await sharp(image.variants.thumb).metadata()).toMatchObject({ width: 160, height: 320 });
  });

  it.skipIf(!heicSupported)("像素内容和原来的照片一致", async () => {
    const photo = await sharp(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="100%" height="100%" fill="#c04040"/></svg>'),
    )
      .jpeg()
      .toBuffer();
    const input = await toHeic(photo, "jpg");

    const image = await processImage(input);
    expectColour(await centerPixel(image.variants.thumb, 240, 160), [0xc0, 0x40, 0x40], "缩略图");
  });

  it.skipIf(!heicSupported)("嵌着 Display P3 配置文件的（iPhone 拍的照片）换算到 sRGB", async () => {
    const input = await toHeicFromPng(sharp(probe()).withIccProfile("p3"));
    const colour = heicColour(input);
    expect(colour.icc).not.toBeNull();
    expect(isWideGamut(colour)).toBe(true);

    // 解码器只管解码，给出来的还是 P3 的数值：不换算的话，留在输出里的就是这一组
    const decoded = await decodeHeic({ buffer: input });
    expectColour([...decoded.data.subarray((30 * 60 + 30) * 4, (30 * 60 + 30) * 4 + 4)], [80, 158, 196], "解码出来的");

    const image = await processImage(input);
    for (const [size, variant] of Object.entries(image.variants)) {
      expectColour(await centerPixel(variant), PROBE, `${size}：`);
    }
  });

  it.skipIf(!heicSupported)("只带着 nclx 标记、没有嵌配置文件的也换算", async () => {
    // 有的相机不嵌配置文件，只在 nclx 里写着“这张是 Display P3”。sips 给不带配置文件的图写的 nclx 是“没说”，
    // 里面的数值原样搬进去：给它一张按 P3 存、但去了配置文件的图，再把 nclx 的编号改过来，就是这样的文件
    const p3Numbers = await sharp(probe()).withIccProfile("p3").png().toBuffer();
    const input = markedAsP3(await toHeicFromPng(sharp(withoutProfile(p3Numbers))));
    expect(heicColour(input)).toEqual({ icc: null, primaries: 12, transfer: 13 });

    const image = await processImage(input);
    expectColour(await centerPixel(image.variants.thumb), PROBE);
  });

  it.skipIf(!heicSupported)("本来就是 sRGB 的不换", async () => {
    // sips 给不带配置文件的图只写一个 nclx（没说是哪一组），给带着 sRGB 配置文件的把配置文件原样嵌进去
    const plain = await toHeicFromPng(sharp(probe()));
    expect(heicColour(plain)).toMatchObject({ icc: null, primaries: 2, transfer: 2 });
    const tagged = await toHeicFromPng(sharp(probe()).withIccProfile("srgb"));
    expect(isWideGamut(heicColour(tagged))).toBe(false);

    for (const input of [plain, tagged]) {
      expect(isWideGamut(heicColour(input))).toBe(false);
      const image = await processImage(input);
      expectColour(await centerPixel(image.variants.thumb), PROBE);
    }
  });
});
