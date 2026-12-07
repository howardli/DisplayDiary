import { randomUUID } from "node:crypto";
import { getSession } from "@/lib/auth/session";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/images/config";
import {
  processImage,
  storageKeys,
  UnsupportedImageError,
} from "@/lib/images/pipeline";
import { insertMedia } from "@/lib/media/mutations";
import { mediaUrl } from "@/lib/images/url";
import { ensureDefaultSpaceId } from "@/lib/spaces/mutations";
import { getStorage } from "@/lib/storage/index";
import type { UploadedPhoto } from "@/lib/api/upload";

/** 上传一张图片，返回它的编号和缩略图地址。保存藏品时再把编号带上。 */
export async function POST(request: Request) {
  if (!(await getSession())) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  const file = (await request.formData()).get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "没有收到文件" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return Response.json({ error: `单张图片不能超过 ${MAX_UPLOAD_LABEL}` }, { status: 413 });
  }

  let image;
  try {
    image = await processImage(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof UnsupportedImageError) {
      return Response.json(
        { error: "无法识别这张图片，请换 JPEG、PNG、WebP 或 HEIC 格式" },
        { status: 415 },
      );
    }
    console.error("处理上传的图片失败", error);
    return Response.json({ error: "处理图片失败，请稍后再试" }, { status: 500 });
  }

  const id = randomUUID();
  const keys = storageKeys(id, image);
  const storage = getStorage();
  await Promise.all([
    storage.put(keys.original, image.variants.original.data),
    storage.put(keys.medium, image.variants.medium.data),
    storage.put(keys.thumb, image.variants.thumb.data),
  ]);

  await insertMedia({
    id,
    spaceId: await ensureDefaultSpaceId(),
    width: image.width,
    height: image.height,
    originalKey: keys.original,
    originalMime: image.variants.original.mime,
    mediumKey: keys.medium,
    thumbKey: keys.thumb,
    bytes: image.variants.original.data.length,
  });

  return Response.json({
    id,
    url: mediaUrl(id, "thumb"),
    width: image.width,
    height: image.height,
  } satisfies UploadedPhoto);
}
