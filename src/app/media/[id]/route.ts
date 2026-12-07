import { getSession } from "@/lib/auth/session";
import type { ImageSize } from "@/lib/images/config";
import { getMediaRow } from "@/lib/media/queries";
import { IMAGE_SIZES } from "@/lib/images/url";
import { getStorage } from "@/lib/storage/index";

// 内容不会再变，所以浏览器可以一直缓存；private 表示只有本人的浏览器能缓存。
const CACHE_CONTROL = "private, max-age=31536000, immutable";

function parseSize(value: string | null): ImageSize {
  return IMAGE_SIZES.find((size) => size === value) ?? "medium";
}

/**
 * 输出一张图片。每次都校验登录，所以图片地址复制给别人也打不开。
 * 用法：/media/图片编号?size=thumb|medium|original，不带 size 取中图。
 */
export async function GET(
  request: Request,
  context: RouteContext<"/media/[id]">,
) {
  if (!(await getSession())) {
    return new Response(null, { status: 401 });
  }

  const { id } = await context.params;
  const row = await getMediaRow(id);
  if (!row) return new Response(null, { status: 404 });

  const size = parseSize(new URL(request.url).searchParams.get("size"));
  const key =
    size === "original"
      ? row.originalKey
      : size === "thumb"
        ? row.thumbKey
        : row.mediumKey;
  const mime = size === "original" ? row.originalMime : "image/webp";

  const etag = `"${id}-${size}"`;
  const headers = {
    "Content-Type": mime,
    "Cache-Control": CACHE_CONTROL,
    ETag: etag,
  };
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }

  const data = await getStorage().get(key);
  if (!data) return new Response(null, { status: 404 });

  return new Response(new Uint8Array(data), { headers });
}
