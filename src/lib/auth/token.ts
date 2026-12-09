import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// 会话和邮件里的令牌：怎么生成、库里存什么。还有邀请码怎么比对。服务器和脚本用，浏览器里的代码不用它。

/** 一个新的令牌：32 字节的随机数，写成网址里能直接放的样式。 */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** 令牌的哈希。库里只存这个（会话和邮件里的令牌都是）：数据库泄露了，也拿不到能用的令牌。 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** 邀请码对不对。没设邀请码（undefined）就是谁都能注册。比的时候从头比到尾，不因为前几位对上了就早一点交卷。 */
export function inviteMatches(expected: string | undefined, given: string): boolean {
  if (!expected) return true;
  const wanted = Buffer.from(expected);
  const got = Buffer.from(given);
  return wanted.length === got.length && timingSafeEqual(wanted, got);
}
