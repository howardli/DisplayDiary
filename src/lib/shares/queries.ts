import "server-only";
// 分享的查询：按令牌找一个开着的分享，按藏品找它开着的分享。改动在 mutations.ts。只能在服务器端使用。
import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { editions, itemShares, items } from "../../db/schema.ts";
import { isShareToken } from "./links.ts";
import type { Share } from "./types.ts";

/**
 * 按令牌找一个开着的分享。令牌不是那个样子的、分享已经关掉的、藏品已经没了的，都交回 null。
 * 公开页（src/app/s/[token]/page.tsx）和图片接口（src/app/media/[id]/route.ts）都用。
 */
export async function findShare(token: string): Promise<Share | null> {
  if (!isShareToken(token)) return null;
  const [row] = await db
    .select({
      itemId: items.id,
      spaceId: items.spaceId,
      editionId: items.editionId,
      workId: editions.workId,
    })
    .from(itemShares)
    .innerJoin(items, eq(items.id, itemShares.itemId))
    .leftJoin(editions, eq(editions.id, items.editionId))
    .where(eq(itemShares.token, token))
    .limit(1);
  return row ?? null;
}

/** 这件藏品开着的分享，交回链接里的令牌。没在分享、或者藏品不归这个空间时是 null。 */
export async function findShareOfItem(spaceId: string, itemId: string): Promise<string | null> {
  const [row] = await db
    .select({ token: itemShares.token })
    .from(itemShares)
    .innerJoin(items, eq(items.id, itemShares.itemId))
    .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
    .limit(1);
  return row?.token ?? null;
}
