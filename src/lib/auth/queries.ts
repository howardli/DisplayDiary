import "server-only";
// 帐号这边的查询，只读：按邮箱或者编号找用户、找一次登录、读限流的计数。改动在 mutations.ts。只能在服务器端使用。
import { and, eq, gt, inArray } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { emailTokens, sessions, throttles, users } from "../../db/base.ts";
import type { ThrottleState } from "./throttle.ts";
import type { Session } from "./types.ts";

export async function findUserByEmail(email: string) {
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return user;
}

export async function findUserById(userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return user;
}

/** 一次登录。已经过期的不要。 */
export async function findSession(sessionId: string): Promise<Session | null> {
  const [row] = await db
    .select({ sessionId: sessions.id, userId: users.id, email: users.email })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

/**
 * 看一个邮件令牌是谁的、做什么用，不动它。找不到、过期了都交回 null。
 * 设密码之前先用它把人认出来：新密码不合规矩的时候链接还得留着，不能先占用。
 */
export async function findEmailToken(
  tokenHash: string,
): Promise<{ userId: string; email: string; signup: boolean } | null> {
  const [row] = await db
    .select({ userId: emailTokens.userId, purpose: emailTokens.purpose, email: users.email })
    .from(emailTokens)
    .innerJoin(users, eq(emailTokens.userId, users.id))
    .where(and(eq(emailTokens.tokenHash, tokenHash), gt(emailTokens.expiresAt, new Date())))
    .limit(1);
  return row ? { userId: row.userId, email: row.email, signup: row.purpose === "signup" } : null;
}

/** 读几个限流窗口现在的样子，顺序和 keys 一样；还没记过数的是 undefined。 */
export async function readThrottles(
  keys: readonly string[],
): Promise<(ThrottleState | undefined)[]> {
  if (keys.length === 0) return [];
  const rows = await db
    .select({ key: throttles.key, count: throttles.count, resetAt: throttles.resetAt })
    .from(throttles)
    .where(inArray(throttles.key, [...keys]));
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return keys.map((key) => {
    const row = byKey.get(key);
    return row && { count: row.count, resetAt: row.resetAt.getTime() };
  });
}
