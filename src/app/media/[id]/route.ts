import { IMAGE_SIZES, type ImageSize } from "@/lib/images/config";
import { getMediaRow } from "@/lib/media/queries";
import { currentSpace } from "@/lib/spaces/guard";
import { getStorage } from "@/lib/storage/index";

// 内容不会再变，所以浏览器可以一直缓存；private 表示只有本人的浏览器能缓存。
const CACHE_CONTROL = "private, max-age=31536000, immutable";

function parseSize(value: string | null): ImageSize {
  return IMAGE_SIZES.find((size) => size === value) ?? "medium";
}

/**
 * 输出一张图片。每次都校验登录，还看这张图归不归这个人：只有他自己空间里的照片，和公共目录里的封面
 * （不归任何空间）才给。所以图片地址复制给别人也打不开。
 * 用法：/media/图片编号?size=thumb|medium|original，不带 size 取中图。
 */
export async function GET(
  request: Request,
  context: RouteContext<"/media/[id]">,
) {
  const space = await currentSpace();
  if (!space) return new Response(null, { status: 401 });

  const { id } = await context.params;
  const row = await getMediaRow(id);
  // 别人的图片和不存在的一样回答，免得从状态码上试出某张图在不在
  if (!row || (row.spaceId !== null && row.spaceId !== space.spaceId)) {
    return new Response(null, { status: 404 });
  }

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
