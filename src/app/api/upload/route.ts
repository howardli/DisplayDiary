import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/images/config";
import { UnsupportedImageError } from "@/lib/images/pipeline";
import { mediaUrl } from "@/lib/images/url";
import { storeUploadedMedia } from "@/lib/media/mutations";
import { currentSpace } from "@/lib/spaces/guard";
import type { UploadedPhoto } from "@/lib/api/upload";

// 给 multipart 头部和边界留 1 MB 余量，在读入整份请求体之前就挡掉明显超限的上传
const MAX_UPLOAD_BODY_BYTES = MAX_UPLOAD_BYTES + 1024 * 1024;

/** 上传一张图片，返回它的编号和缩略图地址。保存藏品时再把编号带上。 */
export async function POST(request: Request) {
  const space = await currentSpace();
  if (!space) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BODY_BYTES) {
    return Response.json({ error: `单张图片不能超过 ${MAX_UPLOAD_LABEL}` }, { status: 413 });
  }

  const file = (await request.formData()).get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "没有收到文件" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return Response.json({ error: `单张图片不能超过 ${MAX_UPLOAD_LABEL}` }, { status: 413 });
  }

  try {
    const saved = await storeUploadedMedia(space.spaceId, Buffer.from(await file.arrayBuffer()));
    return Response.json({
      id: saved.id,
      url: mediaUrl(saved.id, "thumb"),
      width: saved.width,
      height: saved.height,
    } satisfies UploadedPhoto);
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
}
