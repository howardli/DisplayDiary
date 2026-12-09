// 带着分享令牌来取图，这张图给不给。纯函数，图片接口用（见 src/app/media/[id]/route.ts）。
import type { Share, SharedImage } from "./types.ts";

/**
 * 给的只有两类：这件藏品自己的照片；它挂的那个作品名下版本的封面——它自己那个版本的，
 * 或者给这个作品显示的图（见 src/lib/items/queries/sql.ts 的 coverEdition）——目录里的和这个空间自己填的才算。
 * 别人分享出去的、别的作品的、别的空间自己填的封面，一概不给。
 */
export function sharedImageAllowed(image: SharedImage, share: Share): boolean {
  // 照片和版本封面不会同时是（见 src/db/schema.ts 里 media 的 media_single_owner_check）
  if (image.itemId !== null) return image.itemId === share.itemId;
  return (
    image.editionId !== null &&
    image.editionWorkId !== null &&
    image.editionWorkId === share.workId &&
    (image.editionOwnerId === null || image.editionOwnerId === share.spaceId)
  );
}
