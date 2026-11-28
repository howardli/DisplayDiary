// 把一张图交给服务器。表单里的照片和添加页的“拍照”共用。
import { MAX_UPLOAD_BYTES } from "@/lib/images/config";
import type { PhotoDraft } from "./photo-uploader";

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

const newKey = () => Math.random().toString(36).slice(2);

/** 表单里的一张图。服务器给了编号之前先用本地地址预览，太大的直接标成出错。 */
export function createDraft(file: File): PhotoDraft {
  return file.size > MAX_UPLOAD_BYTES
    ? {
        key: newKey(),
        name: file.name,
        file,
        previewUrl: "",
        status: "error",
        error: "超过 25MB",
      }
    : {
        key: newKey(),
        name: file.name,
        file,
        previewUrl: URL.createObjectURL(file),
        status: "uploading",
      };
}
