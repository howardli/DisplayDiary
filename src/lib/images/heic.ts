// HEIC 文件的容器：认品牌、读文件头声明的尺寸、读颜色标记，把 Display P3 的像素换算到 sRGB。
// 只放计算，不依赖 sharp，也不依赖界面。pipeline.ts 用 node 加载它，别的什么都不用带。

/** 上传的不是能处理的图片，或者文件已经损坏。转码那边的错误类型在 pipeline.ts；这里只管 HEIC 容器这一层。 */
export class HeicError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HeicError";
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

interface Box {
  type: string;
  // 正文从哪儿开始、到哪儿为止
  body: number;
  bodyEnd: number;
}

// 装着别的盒的三种盒：meta 是整个文件的目录，iprp 是各个条目共用的属性，ipco 里才是属性本身
const CONTAINERS = new Set(["meta", "iprp", "ipco"]);

/**
 * 遍历 start 到 end 之间的盒，连同 meta、iprp、ipco 里面装的（最多八层）。
 * 每个盒的头是 4 字节的长度、4 字节的类型。长度离谱的、伸到头外面的，读到它就停。
 */
function* walkBoxes(input: Buffer, start = 0, end = input.length, depth = 0): Generator<Box> {
  if (depth > 8) return;
  let offset = start;
  while (offset + 8 <= end) {
    const rawSize = input.readUInt32BE(offset);
    const type = input.toString("ascii", offset + 4, offset + 8);
    let header = 8;
    let boxSize = rawSize;
    if (rawSize === 1) {
      // 长度放在后面 8 个字节里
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
    // 伸到头外面的是文件在这儿被截断了，从它起后面的都不可信
    if (offset + boxSize > end) break;
    const boxEnd = offset + boxSize;
    const body = offset + header;
    yield { type, body, bodyEnd: boxEnd };
    if (CONTAINERS.has(type)) {
      // meta 是 FullBox，正文前有 4 字节的 version + flags
      const childStart = type === "meta" ? body + 4 : body;
      if (childStart < boxEnd) yield* walkBoxes(input, childStart, boxEnd, depth + 1);
    }
    if (boxEnd <= offset) break;
    offset = boxEnd;
  }
}

/**
 * 读出 HEIC 文件头声明的最大像素面积；如果有任何 ispe（Image Spatial Extents）超过像素上限，解码前直接拒绝。
 * 为的是防止恶意 HEIC 在文件头声明超大宽高，让解码器一次性分配数 GB 的像素缓冲（OOM）。
 */
export function assertHeicPixelsWithinLimit(input: Buffer, maxPixels: number): void {
  for (const box of walkBoxes(input, 0, input.length)) {
    if (box.type !== "ispe" || box.body + 12 > box.bodyEnd) continue;
    const width = input.readUInt32BE(box.body + 4);
    const height = input.readUInt32BE(box.body + 8);
    if (width === 0 || height === 0 || width * height > maxPixels) {
      throw new HeicError("图片尺寸超过限制");
    }
  }
}

/** HEIC 文件里对这张图颜色的说明。两种都没有时都是空的。 */
export interface HeicColour {
  // 嵌着的 ICC 配置文件（colr 盒的类型是 prof 或者 rICC）
  icc: Buffer | null;
  // nclx 标记：三原色和传递特性，各是一个编号（含义见 ISO/IEC 23091-3 / H.273）
  primaries: number | null;
  transfer: number | null;
}

/** 读出 HEIC 文件里对颜色的说明。读不懂的、没有的都当作没有。 */
export function heicColour(input: Buffer): HeicColour {
  const colour: HeicColour = { icc: null, primaries: null, transfer: null };
  for (const box of walkBoxes(input)) {
    if (box.type !== "colr" || box.body + 4 > box.bodyEnd) continue;
    const kind = input.toString("ascii", box.body, box.body + 4);
    if ((kind === "prof" || kind === "rICC") && !colour.icc) {
      colour.icc = input.subarray(box.body + 4, box.bodyEnd);
    } else if (
      // 正文是“nclx”加上三原色、传递特性、矩阵系数各 2 字节和 1 个字节的范围标记，一共 11 个字节
      kind === "nclx" &&
      box.body + 11 <= box.bodyEnd &&
      colour.primaries === null
    ) {
      colour.primaries = input.readUInt16BE(box.body + 4);
      colour.transfer = input.readUInt16BE(box.body + 6);
    }
  }
  return colour;
}

type Gamut = "srgb" | "p3" | "unknown";

/**
 * 三原色在 ICC 配置文件里记的是 XYZ，红、绿、蓝各一组。sRGB（和 BT.709 一样）是一组，
 * Display P3（和 BT.2020 一样）是另一组。同一组有两种记法：老一点的配置文件把它换算到 D50 白点之后再记
 * （苹果的 Display P3 配置文件就是这样），新一点的照 D65 原样记。两种都列在这里。
 */
const PRIMARIES: Record<Exclude<Gamut, "unknown">, number[][][]> = {
  srgb: [
    [
      [0.4361, 0.2225, 0.0139],
      [0.3851, 0.7169, 0.0971],
      [0.1431, 0.0606, 0.7141],
    ],
    [
      [0.4124, 0.2127, 0.0193],
      [0.3576, 0.7152, 0.1192],
      [0.1805, 0.0722, 0.9505],
    ],
  ],
  p3: [
    [
      [0.5151, 0.2653, 0.1241],
      [0.292, 0.691, 0.0449],
      [0.1571, 0.0662, 0.7841],
    ],
    [
      [0.5151, 0.2412, 0],
      [0.292, 0.691, 0.0449],
      [0.1571, 0.0662, 0.7841],
    ],
  ],
};

/** 传递曲线是不是 sRGB 那一条，或者和它差不多的 2.2 上下的伽马。HDR 的（PQ、HLG）和线性的都不算。 */
function hasSrgbCurve(curve: Buffer | undefined): boolean {
  if (!curve || curve.length < 14) return false;
  const gamma = (value: number) => value >= 2 && value <= 2.4;
  // curv 的后头是曲线的项数；只有一项时它就是伽马，按 8.8 定点记
  if (curve.toString("ascii", 0, 4) === "curv") {
    return curve.readUInt32BE(8) === 1 && gamma(curve.readUInt16BE(12) / 256);
  }
  // para 是参数曲线：第 0 种是纯伽马，第 3 种是 sRGB 的那一条分段曲线
  if (curve.toString("ascii", 0, 4) === "para") {
    const kind = curve.readUInt16BE(8);
    return kind === 3 || (kind === 0 && gamma(curve.readInt32BE(12) / 65536));
  }
  return false;
}

/** ICC 配置文件说的是哪一组三原色。认不出来的是 unknown。 */
export function iccGamut(profile: Buffer): Gamut {
  // 头 128 字节，接着是标签表：4 字节的个数，然后每个标签 12 字节（名字、位置、长度）
  if (profile.length < 132) return "unknown";
  const tags = new Map<string, Buffer>();
  const count = profile.readUInt32BE(128);
  for (let i = 0; i < count; i++) {
    const at = 132 + i * 12;
    if (at + 12 > profile.length) return "unknown";
    const from = profile.readUInt32BE(at + 4);
    const to = from + profile.readUInt32BE(at + 8);
    if (to > profile.length) return "unknown";
    tags.set(profile.toString("ascii", at, at + 4), profile.subarray(from, to));
  }
  if (!hasSrgbCurve(tags.get("rTRC"))) return "unknown";
  // 每个原色是一个 20 字节的标签：名字、4 个保留字节、X Y Z（按 16.16 定点记）
  const xyz = (name: string) => {
    const tag = tags.get(name);
    return tag && tag.length >= 20
      ? [tag.readInt32BE(8), tag.readInt32BE(12), tag.readInt32BE(16)].map((v) => v / 65536)
      : null;
  };
  const primaries = (["rXYZ", "gXYZ", "bXYZ"] as const).map(xyz);
  if (primaries.some((primary) => primary === null)) return "unknown";
  for (const gamut of ["srgb", "p3"] as const) {
    // 配置文件里的数只记到万分位，差一点算是同一组
    const close = PRIMARIES[gamut].some((written) =>
      written.every((triple, i) =>
        triple.every((value, j) => Math.abs(value - (primaries[i] as number[])[j]) < 0.006),
      ),
    );
    if (close) return gamut;
  }
  return "unknown";
}

// nclx 里“三原色和 BT.2020、Display P3 是同一组”的编号。9 是 BT.2020，12 是 Display P3（D65 白点）
const WIDE_PRIMARIES = new Set([9, 12]);
// 传递特性是普普通通的 SDR 曲线的编号：13 是 sRGB，1、6、7 是和它差不多的 BT.709、BT.601，
// 14、15 是 BT.2020；2 是没写。HDR 的（16 是 PQ，18 是 HLG）、线性的（8）、对数的（9、10）都不在里面
const SDR_TRANSFER = new Set([1, 2, 6, 7, 13, 14, 15]);

/**
 * 这张 HEIC 的像素是不是按 Display P3（或者三原色一样的 BT.2020）记的。是的话得换算到 sRGB，
 * 站里的图一律是 sRGB（见 pipeline.ts 的 processImage）。嵌着配置文件的以配置文件为准；没有的看 nclx 标记。
 * 认不出来的都当作不是：换错了比不换更糟。
 */
export function isWideGamut(colour: HeicColour): boolean {
  if (colour.icc) return iccGamut(colour.icc) === "p3";
  return (
    colour.primaries !== null &&
    colour.transfer !== null &&
    WIDE_PRIMARIES.has(colour.primaries) &&
    SDR_TRANSFER.has(colour.transfer)
  );
}

// Display P3 换到 sRGB。两者的白色都是 D65，sRGB 也是，所以只差在三原色：在线性光下乘一个 3×3 的矩阵。
// 传递曲线两边都按 sRGB 那一条算（Display P3 的配置文件里写的就是它）。每一行加起来是 1，所以灰的不变。
const P3_TO_SRGB = [
  [1.22494018, -0.22494018, 0],
  [-0.04205695, 1.04205695, 0],
  [-0.01963755, -0.07863605, 1.0982736],
] as const;

// 8 位的 sRGB 值 → 线性光
const TO_LINEAR = Float64Array.from({ length: 256 }, (_, value) => {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

// 线性光（0 到 1，分成 16384 格）→ 8 位的 sRGB 值。靠近黑的那一段曲线最陡，这么粗的格子带来的误差不到 0.2 个色阶
const STEPS = 1 << 14;
const FROM_LINEAR = Uint8Array.from({ length: STEPS }, (_, step) => {
  const l = step / (STEPS - 1);
  const s = l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055;
  return Math.round(s * 255);
});

const encode = (linear: number) => FROM_LINEAR[Math.min(STEPS - 1, Math.max(0, Math.round(linear * (STEPS - 1))))];

/**
 * 把一块 Display P3 的 RGBA 像素（每个点 4 个字节）就地换成 sRGB 的数值。透明通道不动。
 * 超出 sRGB 色域的颜色（P3 能表现的饱和红和绿）截到色域的边上。
 */
export function p3ToSrgb(rgba: Buffer): void {
  for (let offset = 0; offset + 3 < rgba.length; offset += 4) {
    const r = TO_LINEAR[rgba[offset]];
    const g = TO_LINEAR[rgba[offset + 1]];
    const b = TO_LINEAR[rgba[offset + 2]];
    for (const [channel, [mr, mg, mb]] of P3_TO_SRGB.entries()) {
      rgba[offset + channel] = encode(r * mr + g * mg + b * mb);
    }
  }
}
