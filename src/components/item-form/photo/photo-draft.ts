// 表单里的一张图：刚选的、传完的、出错的，都记成 PhotoDraft。
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/images/config";

/** 表单里的一张图。上传成功后才有服务器给的编号。 */
export interface PhotoDraft {
  // 在表单里区分每一张图的编号，和服务器无关
  key: string;
  name: string;
  file?: File;
  // 预览地址：新选的图先是本地地址，上传完成后换成服务器上的缩略图
  previewUrl: string;
  mediaId?: string;
  status: "uploading" | "done" | "error";
  error?: string;
}

const newKey = () => Math.random().toString(36).slice(2);

/** 刚选进表单的一张图。服务器给了编号之前先用本地地址预览，太大的直接标成出错。 */
export function createDraft(file: File): PhotoDraft {
  return file.size > MAX_UPLOAD_BYTES
    ? {
        key: newKey(),
        name: file.name,
        file,
        previewUrl: "",
        status: "error",
        error: `超过 ${MAX_UPLOAD_LABEL}`,
      }
    : {
        key: newKey(),
        name: file.name,
        file,
        previewUrl: URL.createObjectURL(file),
        status: "uploading",
      };
}
