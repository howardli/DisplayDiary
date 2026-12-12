import "server-only";
// 帐号这边的改动：用户、邮件里的令牌、会话、限流的计数。查询在 queries.ts。只能在服务器端使用。
import { and, eq, gt, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { emailTokens, sessions, throttles, users, type User } from "../../db/base.ts";
import { SESSION_TTL_SECONDS } from "./cookie.ts";
import { type TokenPurpose } from "./model.ts";
import { type Limit, type ThrottleState } from "./throttle.ts";

/**
 * 建一行只有邮箱的用户：注册的时候先建，点了邮件里的链接设了密码才能登录。
 * 同一个邮箱同时注册两次也只建得出一行（邮箱不能重复），所以建完再按邮箱读一遍。
 */
export async function insertPendingUser(email: string): Promise<User> {
  await db
    .insert(users)
    .values({ email, name: email.slice(0, email.indexOf("@")) })
    .onConflictDoNothing();
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user) throw new Error("用户创建失败");
  return user;
}

/** 换一个新的邮件令牌。同一个人同一种用途只留最新一封邮件里的那个，以前的作废。 */
export async function replaceEmailToken(
  userId: string,
  purpose: TokenPurpose,
  tokenHash: string,
  expiresAt: Date,
): Promise<void> {
  // 靠 (user_id, purpose) 唯一约束原子覆盖，并发重发也不会同时留下两个有效令牌
  await db
    .insert(emailTokens)
    .values({ userId, purpose, tokenHash, expiresAt })
    .onConflictDoUpdate({
      target: [emailTokens.userId, emailTokens.purpose],
      set: { tokenHash, expiresAt, createdAt: new Date() },
    });
}

/**
 * 用掉一个邮件令牌：删掉它。删到了交回 true；找不到、过期了交回 false。
 * 靠删除这一下保证只能用一次：同一个链接同时点开两次，只有一次删得掉。
 * 它是谁的先用 queries.ts 的 findEmailToken 看，看的时候不动它。
 */
export async function consumeEmailToken(tokenHash: string): Promise<boolean> {
  const rows = await db
    .delete(emailTokens)
    .where(and(eq(emailTokens.tokenHash, tokenHash), gt(emailTokens.expiresAt, new Date())))
    .returning({ id: emailTokens.id });
  return rows.length > 0;
}

/** 注册邮件里的链接：给还没设过密码的账号设上，同时记下这个邮箱验证过了。已经设过的不改，交回 false。 */
export async function activateUser(userId: string, passwordHash: string): Promise<boolean> {
  const rows = await db
    .update(users)
    .set({ passwordHash, emailVerifiedAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.passwordHash)))
    .returning({ id: users.id });
  return rows.length > 0;
}

/** 找回密码邮件里的链接：换掉密码，同时记下这个邮箱又验证过一次。 */
export async function resetPassword(userId: string, passwordHash: string): Promise<void> {
  await db
    .update(users)
    .set({ passwordHash, emailVerifiedAt: new Date() })
    .where(eq(users.id, userId));
}

/** 登录之后自己改密码（要填对当前密码的那一种）。 */
export async function changePasswordHash(
  userId: string,
  passwordHash: string,
): Promise<void> {
  await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
}

/** 记下一次登录。顺手删掉这个人早就过期的那些，省得越攒越多。 */
export async function insertSession(sessionId: string, userId: string): Promise<void> {
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date())));
  await db.insert(sessions).values({
    id: sessionId,
    userId,
    expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
  });
}

export async function deleteSession(sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

/** 这个人的登录全部作废。exceptId 是留着不动的那一次（改密码时留着现在用的这个）。 */
export async function deleteSessions(userId: string, exceptId?: string): Promise<void> {
  const mine = exceptId
    ? and(eq(sessions.userId, userId), ne(sessions.id, exceptId))
    : eq(sessions.userId, userId);
  await db.delete(sessions).where(mine);
}

// 过了清零时间的计数就没用了。每次记数都去删太浪费，隔一阵扫一次（上次扫的时间记在这个进程里）
const SWEEP_EVERY_MS = 10 * 60_000;
let sweptAt = 0;

async function sweepExpired(): Promise<void> {
  if (Date.now() - sweptAt < SWEEP_EVERY_MS) return;
  sweptAt = Date.now();
  await db.delete(throttles).where(lt(throttles.resetAt, new Date()));
}

/**
 * 记下一次尝试，交回这个窗口现在的样子（见 throttle.ts 的 isOver、isFull）。
 * 窗口过了清零的时间就从 1 重新数；已经超了就停在上限加一：被拦下的尝试不往上加，等到清零自然解开。
 */
export async function bumpThrottle(key: string, limit: Limit): Promise<ThrottleState> {
  await sweepExpired();
  // 裸的参数驱动不知道是什么类型，要带上 timestamptz
  const now = new Date().toISOString();
  const [row] = await db
    .insert(throttles)
    .values({ key, count: 1, resetAt: new Date(Date.now() + limit.ms) })
    .onConflictDoUpdate({
      target: throttles.key,
      set: {
        count: sql`case
          when ${throttles.resetAt} <= ${now}::timestamptz then 1
          when ${throttles.count} > ${limit.limit} then ${throttles.count}
          else ${throttles.count} + 1
        end`,
        resetAt: sql`case
          when ${throttles.resetAt} <= ${now}::timestamptz then excluded.reset_at
          else ${throttles.resetAt}
        end`,
      },
    })
    .returning({ count: throttles.count, resetAt: throttles.resetAt });
  return { count: row.count, resetAt: row.resetAt.getTime() };
}

export async function deleteThrottles(keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  await db.delete(throttles).where(inArray(throttles.key, [...keys]));
}
