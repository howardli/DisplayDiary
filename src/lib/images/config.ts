// 图片尺寸和上传限制。转码代码在 pipeline.ts 里，客户端只需要这里的常量，
// 所以单独放一个文件，免得把 sharp 带进浏览器的代码里。

// 四档尺寸的最长边，各管一件事：
// - 缩略图：只占一点点大的地方——表单里照片那一小条、搜索联想里的小图。
// - 卡片图：列表里的卡片（网格、陈列架、搜索结果），只有自己上传的照片才有，目录里的封面不存（见 pipeline.ts）。
//   电脑两倍屏上栏位最宽 300 点，要 600 像素；
//   手机三倍屏上一行放三四张，栏位多半在 160 点以内（见 layout.ts 的 cardSizes），这一档都够。
//   以前没有这一档，卡片只能取中图，一张多下三四倍。
// - 中图：详情页的主图。手机上占满一栏，三倍屏上要一千零几十像素。
// - 原图：放大查看用的大图。放大查看时图最高到屏幕高度的八成八、最宽 1600 点
//   （见 src/components/item-detail/photo-gallery.tsx）：手机是三倍屏，长边两千二左右就够一比一显示；
//   电脑两倍屏上横着的照片要两千八九，这一档放大一成多，看不出来。
//   手机拍的 4000 多、5000 多的缩到这一档：再大的细节屏幕上显不出来，文件却要大一倍。
export const SIZE_LIMITS = {
  thumb: 320,
  card: 640,
  medium: 1280,
  original: 2560,
} as const;

export type ImageSize = keyof typeof SIZE_LIMITS;

/** 有哪几档尺寸，从小到大。从上面那份清单里来，加一档时不用再记着改这里。 */
export const IMAGE_SIZES = Object.keys(SIZE_LIMITS) as ImageSize[];

const MAX_UPLOAD_MB = 25;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
/** 图太大时那句话里的“25MB”：表单里先拦一次，到了服务器再拦一次，两处说的是同一个数。 */
export const MAX_UPLOAD_LABEL = `${MAX_UPLOAD_MB}MB`;

// 手机端只接受这三种格式。iPhone 会自动把 HEIC 转成 JPEG 再上传，比传原图快。
export const UPLOAD_ACCEPT = "image/jpeg,image/png,image/webp";
