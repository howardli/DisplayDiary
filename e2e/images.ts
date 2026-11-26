// 测试用的图片：用代码直接拼出纯色的 PNG，不依赖仓库里的文件，也不依赖图片库。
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

/** 一张纯色的 PNG。 */
export function solidPng(width: number, height: number, [r, g, b]: Rgb): Buffer {
  // 每一行开头有一个字节表示过滤方式，这里都是 0（不过滤）
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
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

export const COLORS: Rgb[] = [
  [200, 60, 60],
  [60, 180, 80],
  [60, 90, 210],
  [230, 190, 50],
];

/** 可以直接交给 Playwright 上传的文件。比例是 3:4，和格子一样。 */
export function photo(index: number) {
  return {
    name: `photo-${index}.png`,
    mimeType: "image/png",
    buffer: solidPng(600, 800, COLORS[index % COLORS.length] ?? [0, 0, 0]),
  };
}
