import "server-only";
// 藏品的改动：删除一件藏品，连带没人再用的版本、作品。保存是一个分成几步的流程，写库在 save/write.ts。只能在服务器端使用。
import { and, count, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import type { Tx } from "../../db/types.ts";
import { editions, items, media, works } from "../../db/schema.ts";
import { deleteMediaFiles } from "../media/mutations.ts";
import type { MediaFileKeys } from "../media/types.ts";
import { pruneUnusedTags } from "../tags/mutations.ts";

/**
 * 删除藏品。它的版本没有别的藏品在用、作品也没有别的版本时，一并删掉（见 dropOrphanEdition）。
 * 图片在数据库里是级联删除的，文件要等事务提交之后再删。
 */
export async function deleteItem(spaceId: string, itemId: string): Promise<void> {
  const doomed: MediaFileKeys[] = [];
  await db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
      .limit(1);
    if (!item) throw new Error("要删除的藏品不存在");

    doomed.push(...(await tx.select().from(media).where(eq(media.itemId, item.id))));
    await tx.delete(items).where(eq(items.id, item.id));

    if (item.editionId) await dropOrphanEdition(tx, spaceId, item.editionId, doomed);
  });

  await deleteMediaFiles(doomed);
  // 标签跟着藏品一起没了，没有别的藏品在用的就删掉
  await pruneUnusedTags(spaceId);
}

/**
 * 一个版本已经没有藏品在用了：删掉它；它挂着的作品归这个空间、也没有别的版本了，一并删掉。
 * 删藏品（deleteItem）和修改时换到别的版本上（save/write.ts 的 dropReplaced）都靠它。
 * 只回收归这个空间的版本：公共目录里的版本和作品不归这个空间，留着给别人引用。
 * 版本挂着的图片只记进 doomed，文件等事务提交之后再删（见 media/mutations.ts 的 deleteMediaFiles）。
 * keepWorkId 是这次保存还挂着的作品，它不删：换到同一个作品下的别的版本上时。
 */
export async function dropOrphanEdition(
  tx: Tx,
  spaceId: string,
  editionId: string,
  doomed: MediaFileKeys[],
  keepWorkId?: string | null,
): Promise<void> {
  const [using] = await tx
    .select({ total: count() })
    .from(items)
    .where(eq(items.editionId, editionId));
  if ((using?.total ?? 0) > 0) return;

  // 只回收归这个空间的版本。公共目录里的版本不能删，它挂着的作品也不动
  const [edition] = await tx
    .select({ workId: editions.workId })
    .from(editions)
    .where(and(eq(editions.id, editionId), eq(editions.ownerSpaceId, spaceId)))
    .limit(1);
  if (!edition) return;

  doomed.push(...(await tx.select().from(media).where(eq(media.editionId, editionId))));
  await tx.delete(editions).where(eq(editions.id, editionId));

  if (edition.workId === keepWorkId) return;
  // 作品归这个空间、而且已经没有版本了才删。作品之间的关系会跟着作品一起级联删除。
  const [left] = await tx
    .select({ total: count() })
    .from(editions)
    .where(eq(editions.workId, edition.workId));
  if ((left?.total ?? 0) === 0) {
    await tx
      .delete(works)
      .where(and(eq(works.id, edition.workId), eq(works.ownerSpaceId, spaceId)));
  }
}
