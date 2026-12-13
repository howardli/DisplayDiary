import { isUuid } from "@/lib/core/text";
import { IMAGE_SIZES, type ImageSize } from "@/lib/images/config";
import { previewJpeg } from "@/lib/images/pipeline";
import { PREVIEW_SIZE, SHARE_PARAM } from "@/lib/images/url";
import { getMediaRow } from "@/lib/media/queries";
import type { MediaRow } from "@/lib/media/types";
import { findShare } from "@/lib/shares/queries";
import { sharedImageAllowed } from "@/lib/shares/model";
import { currentSpace } from "@/lib/spaces/guard";
import { getStorage } from "@/lib/storage/index";

// 内容不会再变，所以浏览器可以一直缓存；private 表示只有本人的浏览器能缓存。
const CACHE_CONTROL = "private, max-age=31536000, immutable";

/** 地址上要的那一档：存着的四档之一，或者给聊天软件的预览卡片用的 preview（见 url.ts 的 PREVIEW_SIZE）。不写、不认识的都当中图。 */
function parseSize(value: string | null): ImageSize | typeof PREVIEW_SIZE {
  return value === PREVIEW_SIZE
    ? PREVIEW_SIZE
    : (IMAGE_SIZES.find((size) => size === value) ?? "medium");
}

// 每一档的文件记在图片记录的哪一栏上
const KEY_COLUMN = {
  thumb: "thumbKey",
  card: "cardKey",
  medium: "mediumKey",
  original: "originalKey",
} as const;

/** 把图片的某一档发出去。带着 ETag，浏览器手里那一版还一样时回 304。 */
async function sendImage(request: Request, id: string, row: MediaRow): Promise<Response> {
  const size = parseSize(new URL(request.url).searchParams.get("size"));
  // preview 没有自己的文件：拿中图现转成 JPEG
  const preview = size === PREVIEW_SIZE;
  const key = preview ? row.mediumKey : row[KEY_COLUMN[size]];
  // 原图这一档按记录上写的格式发：现在存的都是 WebP，以前存的可能是 JPEG、PNG
  const mime = preview ? "image/jpeg" : size === "original" ? row.originalMime : "image/webp";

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

  // 预览卡片那一档不占存储，聊天软件来取的时候才转
  const body = preview ? await previewJpeg(data) : data;
  return new Response(new Uint8Array(body), { headers });
}

/** 按登录状态认：只有他自己空间里的照片，和公共目录里的封面（不归任何空间）才给。 */
async function serveToOwner(request: Request, id: string): Promise<Response> {
  const space = await currentSpace();
  if (!space) return new Response(null, { status: 401 });

  const row = await getMediaRow(id);
  // 别人的图片和不存在的一样回答，免得从状态码上试出某张图在不在
  if (!row || (row.spaceId !== null && row.spaceId !== space.spaceId)) {
    return new Response(null, { status: 404 });
  }
  return sendImage(request, id, row);
}

/**
 * 输出一张图片。每次都认一遍是谁来取，两种来客：
 * - 登录的人：只有他自己空间里的照片，和公共目录里的封面才给。所以图片地址复制给别人也打不开。
 * - 带着分享令牌的（分享出去的公开页上的图，见 src/lib/shares/）：这件藏品的照片和它挂的那个作品名下版本的封面才给
 *   （见 shares/model.ts 的 sharedImageAllowed），不用登录。
 * 令牌对不上这张图（分享关掉了，是别的藏品的图）时退回去按登录状态认：主人自己打开分享页，图还是他的。
 * 用法：/media/图片编号?size=thumb|card|medium|original，不带 size 取中图；size=preview 给聊天软件的预览卡片用，是现转的 JPEG。
 */
export async function GET(
  request: Request,
  context: RouteContext<"/media/[id]">,
) {
  const { id } = await context.params;
  if (!isUuid(id)) return new Response(null, { status: 404 });

  const token = new URL(request.url).searchParams.get(SHARE_PARAM);
  if (token) {
    const [row, share] = await Promise.all([getMediaRow(id), findShare(token)]);
    if (row && share && sharedImageAllowed(row, share)) return sendImage(request, id, row);
  }
  return serveToOwner(request, id);
}
