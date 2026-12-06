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

/** 可以直接交给 Playwright 上传的文件。竖版照片的比例，3:4。 */
export function photo(index: number) {
  return {
    name: `photo-${index}.png`,
    mimeType: "image/png",
    buffer: solidPng(600, 800, COLORS[index % COLORS.length] ?? BLACK),
  };
}

// ---------- ISBN ----------

/** EAN-13（ISBN-13 也是它）的校验位：奇数位乘 1、偶数位乘 3，加起来凑到 10 的倍数差多少。 */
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
