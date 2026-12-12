import "server-only";
// 标签的改动：给一件藏品换标签，删掉没有人用的标签。查询在 queries.ts。只能在服务器端使用。
import { and, eq, notInArray, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { itemTags, tags } from "../../db/schema.ts";
import type { Tx } from "../../db/types.ts";

/**
 * 把一件藏品的标签换成 names。名字不分大小写，同一个空间里同一个名字只有一个标签。
 * 在保存藏品的事务里调用。
 */
export async function setItemTags(
  tx: Tx,
  spaceId: string,
  itemId: string,
  names: readonly string[],
): Promise<void> {
  // 按小写名字排序后一次性批量插入，避免并发保存顺序相反的新标签时按不同顺序锁唯一索引导致死锁
  const ordered = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  if (ordered.length > 0) {
    await tx
      .insert(tags)
      .values(ordered.map((name) => ({ spaceId, name })))
      .onConflictDoNothing();
  }
  const wanted: { id: string }[] = [];
  for (const name of ordered) {
    const [row] = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.spaceId, spaceId), sql`lower(${tags.name}) = lower(${name})`))
      .limit(1);
    if (row) wanted.push(row);
  }

  const ids = wanted.map((row) => row.id);
  await tx.delete(itemTags).where(
    and(
      eq(itemTags.itemId, itemId),
      ids.length > 0 ? notInArray(itemTags.tagId, ids) : undefined,
    ),
  );
  if (ids.length > 0) {
    await tx
      .insert(itemTags)
      .values(ids.map((tagId) => ({ itemId, tagId })))
      .onConflictDoNothing();
  }
}

/** 删掉这个空间里已经没有藏品在用的标签。 */
export async function pruneUnusedTags(spaceId: string): Promise<number> {
  const rows = await db
    .delete(tags)
    .where(
      and(
        eq(tags.spaceId, spaceId),
        sql`not exists (select 1 from ${itemTags} where ${itemTags.tagId} = ${tags.id})`,
      ),
    )
    .returning({ id: tags.id });
  return rows.length;
}
