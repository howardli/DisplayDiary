// 生成应用图标：浏览器标签页上的、添加到主屏幕时用的。
// 改了下面的图形之后重新运行：npm run make:icons
import sharp from "sharp";

// 一面暖色的深色墙，一条木质搁板，上面立着三件高矮不一的藏品。
function artwork(size, { padded = false, corners = "112" } = {}) {
  // 添加到主屏幕时系统可能会裁掉边缘，所以留出一圈空白
  const scale = padded ? 0.78 : 1;
  const offset = (512 - 512 * scale) / 2;
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
      <rect width="512" height="512" rx="${corners}" fill="#1c1612" />
      <g transform="translate(${offset} ${offset}) scale(${scale})">
        <rect x="124" y="150" width="92" height="200" rx="12" fill="#c9554f" />
        <rect x="228" y="212" width="92" height="138" rx="12" fill="#e3b341" />
        <rect x="332" y="180" width="76" height="170" rx="12" fill="#4e9b6f" />
        <rect x="96" y="348" width="320" height="24" rx="8" fill="#b08a5c" />
        <rect x="96" y="372" width="320" height="16" rx="8" fill="#000000" opacity="0.3" />
      </g>
    </svg>
  `;
}

async function png(size, options) {
  return sharp(Buffer.from(artwork(size, options))).png().toBuffer();
}

// 把一张 PNG 包成 .ico 文件。浏览器会自动去找 /favicon.ico，所以需要这个格式。
function ico(image, size) {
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

await (await import("node:fs/promises")).writeFile(
  "public/favicon.ico",
  ico(await png(48, { corners: "0" }), 48),
);
console.log("已生成 public/favicon.ico");
