// 测试用的图片：用代码直接拼出 PNG，不依赖仓库里的文件，也不依赖图片库。
import { crc32, deflateSync } from "node:zlib";

type Rgb = [number, number, number];

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])) >>> 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

/** 一张真彩色的 PNG，每个点的颜色由 pixel 决定。 */
function png(width: number, height: number, pixel: (x: number, y: number) => Rgb): Buffer {
  // 每一行开头有一个字节表示过滤方式，这里都是 0（不过滤）
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const offset = y * stride + 1 + x * 3;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 每个通道 8 位
  header[9] = 2; // 真彩色

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** 一张纯色的 PNG。 */
export function solidPng(width: number, height: number, [r, g, b]: Rgb): Buffer {
  return png(width, height, () => [r, g, b]);
}

export const COLORS: Rgb[] = [
  [200, 60, 60],
  [60, 180, 80],
  [60, 90, 210],
  [230, 190, 50],
];

const BLACK: Rgb = [0, 0, 0];

/** 可以直接交给 Playwright 上传的文件。比例是 3:4，和格子一样。 */
export function photo(index: number) {
  return {
    name: `photo-${index}.png`,
    mimeType: "image/png",
    buffer: solidPng(600, 800, COLORS[index % COLORS.length] ?? BLACK),
  };
}

// ---------- 条形码 ----------

// EAN-13 的编码表。一位数字编成七个模块：左边六位用 L 码或者 G 码，右边六位用 R 码。
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
// 第一位是几，决定左边六位各用 L 还是 G
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** EAN-13 的校验位：奇数位乘 1、偶数位乘 3，加起来凑到 10 的倍数差多少。 */
export function ean13CheckDigit(first12: string): number {
  const sum = first12
    .split("")
    .reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

/** 用 12 位数字拼出一个校验位对得上的 EAN-13。 */
export function ean13(first12: string): string {
  return first12 + ean13CheckDigit(first12);
}

/** 一张画着 EAN-13 条形码的 PNG，白底黑条，两边留足空白。 */
export function ean13Png(code: string, module = 4, height = 160): Buffer {
  const digits = code.split("").map(Number);
  const bits = [
    "101",
    ...digits.slice(1, 7).map((digit, index) => (PARITY[digits[0]]?.[index] === "L" ? L : G)[digit] ?? ""),
    "01010",
    ...digits.slice(7).map((digit) => R[digit] ?? ""),
    "101",
  ].join("");
  // 两侧各留十个模块的空白，读码的时候靠它分清条码的边界
  const quiet = 10;
  const width = (bits.length + quiet * 2) * module;

  return png(width, height, (x) => {
    const column = Math.floor(x / module) - quiet;
    return bits[column] === "1" ? BLACK : ([255, 255, 255] as Rgb);
  });
}

/** 可以直接交给 Playwright 上传的条形码图片。 */
export function barcodeImage(code: string) {
  return { name: `barcode-${code}.png`, mimeType: "image/png", buffer: ean13Png(code) };
}
