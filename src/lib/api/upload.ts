// /api/upload 的约定：上传一张图片，服务器答它的编号和缩略图地址。保存藏品时再把编号带上。
// 这里是浏览器那一端；服务器那一端在 src/app/api/upload/route.ts。
export interface UploadedPhoto {
  id: string;
  url: string;
  width: number;
  height: number;
}

/** 上传一张图。失败时抛出一句可以直接给使用者看的说明。 */
export async function uploadPhoto(file: File): Promise<UploadedPhoto> {
  const form = new FormData();
  form.set("file", file);
  const response = await fetch("/api/upload", { method: "POST", body: form });
  const data = (await response.json().catch(() => ({}))) as Partial<UploadedPhoto> & {
    error?: string;
  };
  if (!response.ok || !data.id || !data.url) {
    throw new Error(data.error ?? `上传失败（${response.status}）`);
  }
  return { id: data.id, url: data.url, width: data.width ?? 0, height: data.height ?? 0 };
}
