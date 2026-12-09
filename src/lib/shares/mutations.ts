import "server-only";
// 分享的改动：开始分享一件藏品（生成链接）、关掉分享。只能在服务器端使用。
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { itemShares, items } from "../../db/schema.ts";
import { newToken } from "../auth/token.ts";

export type ShareResult = { ok: true; token: string } | { ok: false; error: string };

// 这个空间里的这一件藏品。分享的改动只认它：别的空间的藏品，编号报上来也不动。
const ownItem = (spaceId: string, itemId: string) =>
  db.select({ id: items.id }).from(items).where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)));

/**
 * 开始分享这件藏品，交回链接里的令牌。
 * 已经在分享着的不换令牌，交回原来那一个：免得点了两下，先前发出去的链接就作废了。
 * 藏品不归这个空间、或者已经没了时什么都不动。
 */
export async function startShare(spaceId: string, itemId: string): Promise<ShareResult> {
  const [own] = await ownItem(spaceId, itemId).limit(1);
  if (!own) return { ok: false, error: "这件藏品不在了，刷新页面再看" };

  await db.insert(itemShares).values({ itemId, token: newToken() }).onConflictDoNothing();
  const [share] = await db
    .select({ token: itemShares.token })
    .from(itemShares)
    .where(eq(itemShares.itemId, itemId))
    .limit(1);
  // 刚写进去的这一行这会儿没了，只可能是同时有人关掉了分享：让他再点一次
  return share ? { ok: true, token: share.token } : { ok: false, error: "没有分享成功，再试一次" };
}

/** 关掉这件藏品的分享。原来发出去的链接之后打不开；再分享是一个新的链接。 */
export async function stopShare(spaceId: string, itemId: string): Promise<void> {
  await db.delete(itemShares).where(inArray(itemShares.itemId, ownItem(spaceId, itemId)));
}
