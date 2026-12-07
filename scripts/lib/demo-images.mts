// 用代码生成示例图片：纯 PNG 编码，不依赖图片库。
// 图片是渐变色，可以带一个居中的圆（像唱片、钱币），只是用来看排版的。
import { crc32, deflateSync } from "node:zlib";

// 一个颜色：红、绿、蓝各多少（0 到 255，中间算的时候可以带小数）
type Rgb = number[];

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])) >>> 0);
  return Buffer.concat([length, name, data, crc]);
}

const rgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const mix = (a: Rgb, b: Rgb, t: number): Rgb =>
  a.map((value, index) => value + (b[index] - value) * t);

// 按位置在几种颜色之间过渡
function sampleGradient(colors: Rgb[], t: number): Rgb {
  const steps = colors.length - 1;
  const index = Math.min(Math.floor(t * steps), steps - 1);
  return mix(colors[index], colors[index + 1], t * steps - index);
}

const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

/**
 * 一张从上到下渐变的图。
 * stops 是渐变的颜色；disc 是居中圆的颜色，圆心可以有一个小孔。
 */
export function gradientPng(
  width: number,
  height: number,
  stops: readonly string[],
  { disc, hole }: { disc?: string; hole?: string } = {},
): Buffer {
  const colors = stops.map(rgb);
  const discColor = disc ? rgb(disc) : null;
  const holeColor = hole ? rgb(hole) : null;
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y++) {
    const ny = y / (height - 1) - 0.5;
    const base = sampleGradient(colors, y / (height - 1));
    raw[y * stride] = 0; // 这一行不过滤
    for (let x = 0; x < width; x++) {
      const nx = x / (width - 1) - 0.5;
      // 斜向的光泽加一点暗角，看起来不那么死板
      const light = 1.06 - 0.3 * (nx * nx + ny * ny) + 0.16 * (nx - ny);
      let [r, g, b] = base.map((value) => value * light);

      if (discColor) {
        const radius = Math.min(width, height) * 0.36;
        const distance = Math.hypot(x - width / 2, (y - height / 2) * (width / height));
        if (distance < radius) {
          // 圆盘上有一点立体感
          const shade = 1.1 - 0.22 * (distance / radius) + 0.08 * (nx - ny);
          [r, g, b] = discColor.map((value) => value * shade);
        }
      }
      if (holeColor) {
        const distance = Math.hypot(x - width / 2, y - height / 2);
        if (distance < Math.min(width, height) * 0.07) {
          [r, g, b] = holeColor;
        }
      }

      const offset = y * stride + 1 + x * 3;
      raw[offset] = clamp(r);
      raw[offset + 1] = clamp(g);
      raw[offset + 2] = clamp(b);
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
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
