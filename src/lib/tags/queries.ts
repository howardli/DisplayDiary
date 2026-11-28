// 标签：藏品上随意打的标记。只能在服务器端使用。
import "server-only";
import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PostgresJsTransaction } from "drizzle-orm/postgres-js";
import { db } from "@/db";
import { itemTags, tags, type Tag } from "@/db/schema";
import type * as schema from "@/db/schema";

// 保存藏品的事务。标签要和藏品在同一个事务里写
type Tx = PostgresJsTransaction<typeof schema, ExtractTablesWithRelations<typeof schema>>;

export interface UsedTag {
  id: string;
  name: string;
  // 有几件藏品在用
  count: number;
}

/**
 * 正在用的标签，用得多的在前。
 * 没有藏品在用的标签会被删掉，所以这里不用另外过滤。
 */
export async function listUsedTags(spaceId: string): Promise<UsedTag[]> {
  return db
    .select({
      id: tags.id,
      name: tags.name,
      count: sql<number>`count(${itemTags.itemId})::int`,
    })
    .from(tags)
    .innerJoin(itemTags, eq(itemTags.tagId, tags.id))
    .where(eq(tags.spaceId, spaceId))
    .groupBy(tags.id, tags.name)
    .orderBy(sql`count(${itemTags.itemId}) desc`, asc(tags.name));
}

/** 一件藏品的标签，按名字排。 */
export async function tagsForItem(itemId: string): Promise<Pick<Tag, "id" | "name">[]> {
  return db
    .select({ id: tags.id, name: tags.name })
    .from(itemTags)
    .innerJoin(tags, eq(itemTags.tagId, tags.id))
    .where(eq(itemTags.itemId, itemId))
    .orderBy(asc(tags.name));
}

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
  const wanted: { id: string }[] = [];
  for (const name of names) {
    await tx.insert(tags).values({ spaceId, name }).onConflictDoNothing();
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
