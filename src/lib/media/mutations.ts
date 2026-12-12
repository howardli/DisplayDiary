import "server-only";
// 图片记录的改动：上传落盘并入库、插入、挂到藏品或版本上、删掉，删记录时连磁盘上的文件一起删。查询在 queries.ts。只能在服务器端使用。
import { randomUUID } from "node:crypto";
import { and, eq, isNull, ne, notInArray, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { media, type Media } from "../../db/schema.ts";
import { processImage, storageKeys } from "../images/pipeline.ts";
import { getStorage } from "../storage/index.ts";
import type { MediaFileKeys, PhotoInput } from "./types.ts";

type NewMedia = typeof media.$inferInsert;

const fileKeys = {
  id: media.id,
  originalKey: media.originalKey,
  mediumKey: media.mediumKey,
  thumbKey: media.thumbKey,
} as const;

/**
 * 删掉这些图片的文件。要在数据库里的记录删掉之后再调用：
 * 文件删失败只会留下没人引用的垃圾文件，反过来做的话，
 * 失败时会出现指向不存在文件的记录。
 */
export async function deleteMediaFiles(rows: MediaFileKeys[]): Promise<void> {
  const storage = getStorage();
  const keys = rows.flatMap((row) => [
    row.originalKey,
    row.mediumKey,
    row.thumbKey,
  ]);
  const results = await Promise.allSettled(
    keys.map((key) => storage.delete(key)),
  );
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`删除图片文件失败：${keys[index]}`, result.reason);
    }
  });
}

export async function insertMedia(row: NewMedia): Promise<Media> {
  const [inserted] = await db.insert(media).values(row).returning();
  return inserted;
}

/**
 * 处理并保存一张用户上传的图片：转成三档尺寸写入存储，再记一条待关联的媒体记录。
 * 记库失败时把刚写进存储的三份文件删掉，不留孤儿文件。
 */
export async function storeUploadedMedia(
  spaceId: string,
  bytes: Buffer,
): Promise<{ id: string; width: number; height: number }> {
  const image = await processImage(bytes);
  const id = randomUUID();
  const keys = storageKeys(id, image);
  const storage = getStorage();
  await Promise.all([
    storage.put(keys.original, image.variants.original.data),
    storage.put(keys.medium, image.variants.medium.data),
    storage.put(keys.thumb, image.variants.thumb.data),
  ]);

  try {
    await insertMedia({
      id,
      spaceId,
      width: image.width,
      height: image.height,
      originalKey: keys.original,
      originalMime: image.variants.original.mime,
      mediumKey: keys.medium,
      thumbKey: keys.thumb,
      bytes: image.variants.original.data.length,
    });
  } catch (error) {
    await deleteMediaFiles([
      { id, originalKey: keys.original, mediumKey: keys.medium, thumbKey: keys.thumb },
    ]);
    throw error;
  }

  return { id, width: image.width, height: image.height };
}

/**
 * 把照片挂到藏品上，顺序就是显示顺序。
 * 只认还没关联、或者本来就属于这个藏品的照片，别的会被忽略。
 * 这个藏品名下不在清单里的照片会被删掉。
 */
export async function attachPhotos(
  itemId: string,
  photos: PhotoInput[],
): Promise<void> {
  const stale = await db.transaction(async (tx) => {
    for (const [index, photo] of photos.entries()) {
      await tx
        .update(media)
        .set({ itemId, isCover: photo.isCover, sortOrder: index })
        .where(
          and(
            eq(media.id, photo.mediaId),
            isNull(media.editionId),
            // 只接管没人要的，或者本来就是自己的照片
            sql`(${media.itemId} is null or ${media.itemId} = ${itemId})`,
          ),
        );
    }

    return tx
      .delete(media)
      .where(
        and(
          eq(media.itemId, itemId),
          photos.length === 0
            ? undefined
            : notInArray(
                media.id,
                photos.map((photo) => photo.mediaId),
              ),
        ),
      )
      .returning(fileKeys);
  });

  await deleteMediaFiles(stale);
}

/**
 * 设置版本的官方封面。传 null 表示删掉封面。
 * 新封面必须是还没关联到任何东西的图片，或者本来就是这一个版本的封面。
 */
export async function setEditionCover(
  editionId: string,
  mediaId: string | null,
): Promise<void> {
  const stale = await db.transaction(async (tx) => {
    if (mediaId) {
      await tx
        .update(media)
        .set({ editionId, itemId: null })
        .where(
          and(
            eq(media.id, mediaId),
            isNull(media.itemId),
            sql`(${media.editionId} is null or ${media.editionId} = ${editionId})`,
          ),
        );
    }

    return tx
      .delete(media)
      .where(
        and(
          eq(media.editionId, editionId),
          mediaId ? ne(media.id, mediaId) : undefined,
        ),
      )
      .returning(fileKeys);
  });

  await deleteMediaFiles(stale);
}

/**
 * 删掉上传了但一直没有关联到藏品或版本上的图片，返回清理的数量。
 * 公共目录里的封面挂在版本上，不算没人要的。
 */
export async function deleteOrphanMedia(olderThanHours = 24): Promise<number> {
  const rows = await db
    .delete(media)
    .where(
      and(
        isNull(media.itemId),
        isNull(media.editionId),
        sql`${media.createdAt} < now() - make_interval(hours => ${olderThanHours})`,
      ),
    )
    .returning(fileKeys);
  await deleteMediaFiles(rows);
  return rows.length;
}
