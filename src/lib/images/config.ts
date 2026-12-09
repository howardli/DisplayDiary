// 图片尺寸和上传限制。转码代码在 pipeline.ts 里，客户端只需要这里的常量，
// 所以单独放一个文件，免得把 sharp 带进浏览器的代码里。

// 三档尺寸的最长边。手机照片一般不会超过原图这一档。
export const SIZE_LIMITS = {
  thumb: 320,
  medium: 1280,
  original: 4096,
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
