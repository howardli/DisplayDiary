import "server-only";
// 藏品的改动：删除一件藏品，连带没人再用的版本、作品。保存是一个分成几步的流程，写库在 save/write.ts。只能在服务器端使用。
import { and, count, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { editions, items, media, works, type Media } from "../../db/schema.ts";
import { deleteMediaFiles } from "../media/mutations.ts";
import { pruneUnusedTags } from "../tags/mutations.ts";

/**
 * 删除藏品。它的版本没有别的藏品在用、作品也没有别的版本时，一并删掉。
 * 来自公共目录的版本和作品不归这个空间，留着给别人引用。
 * 图片在数据库里是级联删除的，文件要等事务提交之后再删。
 */
export async function deleteItem(spaceId: string, itemId: string): Promise<void> {
  const files = await db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
      .limit(1);
    if (!item) throw new Error("要删除的藏品不存在");

    const doomed: Media[] = await tx
      .select()
      .from(media)
      .where(eq(media.itemId, item.id));
    await tx.delete(items).where(eq(items.id, item.id));

    if (item.editionId) {
      const editionId = item.editionId;
      const [using] = await tx
        .select({ total: count() })
        .from(items)
        .where(eq(items.editionId, editionId));
      if ((using?.total ?? 0) > 0) return doomed;

      // 只回收归这个空间的版本。公共目录里的版本不能删。
      const [edition] = await tx
        .select()
        .from(editions)
        .where(and(eq(editions.id, editionId), eq(editions.ownerSpaceId, spaceId)))
        .limit(1);
      if (!edition) return doomed;

      doomed.push(
        ...(await tx.select().from(media).where(eq(media.editionId, editionId))),
      );
      await tx.delete(editions).where(eq(editions.id, editionId));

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

    return doomed;
  });

  await deleteMediaFiles(files);
  // 标签跟着藏品一起没了，没有别的藏品在用的就删掉
  await pruneUnusedTags(spaceId);
}
