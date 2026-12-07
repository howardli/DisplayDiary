import "server-only";
// 标签的查询：正在用的标签、一件藏品的标签。改动的两个函数在 mutations.ts。只能在服务器端使用。
import { asc, eq, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { itemTags, tags, type Tag } from "../../db/schema.ts";
import type { UsedTag } from "./types.ts";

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
