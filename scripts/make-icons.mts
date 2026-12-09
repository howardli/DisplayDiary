// 生成应用图标：浏览器标签页上的、添加到主屏幕时用的。
// 改了下面的图形之后重新运行：npm run make:icons
import { writeFile } from "node:fs/promises";
import sharp from "sharp";

// padded：四周留一圈空白；corners：背景圆角的半径
interface ArtworkOptions {
  padded?: boolean;
  corners?: string;
}

// 一面暖色的深色墙，前面一个纸盒，里面立着三件高矮不一的藏品，露出上半截。
function artwork(size: number, { padded = false, corners = "112" }: ArtworkOptions = {}): string {
  // 添加到主屏幕时系统可能会裁掉边缘，所以留出一圈空白
  const scale = padded ? 0.78 : 1;
  const offset = (512 - 512 * scale) / 2;
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
      <rect width="512" height="512" rx="${corners}" fill="#1c1612" />
      <g transform="translate(${offset} ${offset}) scale(${scale})">
        <rect x="104" y="392" width="304" height="14" rx="7" fill="#000000" opacity="0.35" />
        <rect x="104" y="166" width="304" height="110" rx="10" fill="#6b4f36" />
        <rect x="140" y="118" width="80" height="170" rx="12" fill="#c9554f" />
        <rect x="236" y="148" width="84" height="140" rx="12" fill="#e3b341" />
        <rect x="334" y="130" width="64" height="158" rx="12" fill="#4e9b6f" />
        <rect x="96" y="262" width="320" height="130" rx="14" fill="#b08a5c" />
        <rect x="96" y="262" width="320" height="14" rx="7" fill="#d6b083" />
      </g>
    </svg>
  `;
}

async function png(size: number, options: ArtworkOptions): Promise<Buffer> {
  return sharp(Buffer.from(artwork(size, options))).png().toBuffer();
}

// 把一张 PNG 包成 .ico 文件。浏览器会自动去找 /favicon.ico，所以需要这个格式。
function ico(image: Buffer, size: number): Buffer {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // 保留
  header.writeUInt16LE(1, 2); // 类型：图标
  header.writeUInt16LE(1, 4); // 里面只有一张图
  header.writeUInt8(size, 6); // 宽
  header.writeUInt8(size, 7); // 高
  header.writeUInt16LE(1, 10); // 图层数
  header.writeUInt16LE(32, 12); // 每个像素的位数
  header.writeUInt32LE(image.length, 14); // 图片数据的大小
  header.writeUInt32LE(22, 18); // 图片数据从哪里开始
  return Buffer.concat([header, image]);
}

const targets = [
  { file: "icon-192.png", size: 192 },
  { file: "icon-512.png", size: 512 },
  { file: "icon-maskable-512.png", size: 512, padded: true },
  // 苹果设备不支持透明，而且会自己加圆角，所以做成完整的方块
  { file: "apple-touch-icon.png", size: 180, corners: "0" },
];

for (const target of targets) {
  await sharp(await png(target.size, target)).toFile(`public/icons/${target.file}`);
  console.log(`已生成 public/icons/${target.file}`);
}

await writeFile(
  "public/favicon.ico",
  ico(await png(48, { corners: "0" }), 48),
);
console.log("已生成 public/favicon.ico");
