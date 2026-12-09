import "server-only";
// 图片的查询：一条记录、一个藏品的所有照片、刚上传还没关联的那几个。写入和删除在 mutations.ts。只能在服务器端使用。
import { and, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { editions, media, type Media } from "../../db/schema.ts";

/** 一条图片记录，连同它挂的版本属于哪个作品、归哪个空间。图片接口认分享令牌时要看（见 src/lib/shares/model.ts）。 */
export type MediaRow = Media & {
  editionWorkId: string | null;
  editionOwnerId: string | null;
};

export async function getMediaRow(id: string): Promise<MediaRow | undefined> {
  // 带上版本那两列只能连表，所以各列在这里列出来
  const columns = getTableColumns(media);
  const [row] = await db
    .select({ ...columns, editionWorkId: editions.workId, editionOwnerId: editions.ownerSpaceId })
    .from(media)
    .leftJoin(editions, eq(media.editionId, editions.id))
    .where(eq(media.id, id))
    .limit(1);
  return row;
}

/** 一个藏品的所有照片，主图排在最前面。 */
export async function listPhotos(itemId: string): Promise<Media[]> {
  return db
    .select()
    .from(media)
    .where(eq(media.itemId, itemId))
    .orderBy(sql`${media.isCover} desc`, sql`${media.sortOrder} asc`);
}

/**
 * 刚上传、还没有关联到任何东西的图片里，属于这个空间的那几个，按传进来的顺序。
 * 从添加页拍了照片再进表单时用：照片的编号记在网址上，表单打开时再认一遍。
 */
export async function findPendingUploads(spaceId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: media.id })
    .from(media)
    .where(
      and(
        inArray(media.id, ids),
        eq(media.spaceId, spaceId),
        isNull(media.itemId),
        isNull(media.editionId),
      ),
    );
  const found = new Set(rows.map((row) => row.id));
  return ids.filter((id) => found.has(id));
}
