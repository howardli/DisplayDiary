import "server-only";
// 登录状态的读取和写入。cookie 里是加密过的会话令牌，真正的会话在数据库里（base.ts 的 sessions），所以随时能作废。
// 只能在服务器端使用。
import { cacheLife } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sealData, unsealData } from "iron-session";
import { SESSION_COOKIE, SESSION_TTL_SECONDS } from "./cookie.ts";
import { deleteSession, insertSession } from "./mutations.ts";
import { findSession } from "./queries.ts";
import { hashToken, newToken } from "./token.ts";
import type { Session } from "./types.ts";

function sessionPassword() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "SESSION_SECRET 没有配置，或者不足 32 位。请参照 .env.example 设置。",
    );
  }
  return secret;
}

/** 启动时检查会话密钥是否配齐（见 src/instrumentation.ts），缺配就不让启动。 */
export function checkSessionSecret(): void {
  sessionPassword();
}

const sealOptions = () => ({ password: sessionPassword(), ttl: SESSION_TTL_SECONDS });

/** 解开 cookie 里的会话令牌。没有 cookie、过期了、被改过、换了密钥，都交回 null。 */
async function sessionToken(): Promise<string | null> {
  const seal = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!seal) return null;
  try {
    const data = await unsealData<Partial<{ sid: string }>>(seal, sealOptions());
    return typeof data?.sid === "string" ? data.sid : null;
  } catch {
    // 解不开的就当没登录，别让一个坏掉的 cookie 把每一页都变成报错
    return null;
  }
}

/**
 * 读取登录状态，没登录时返回 null。
 * 服务器操作和接口里用这个，由调用方决定怎么拒绝未登录的请求。
 */
export async function getSession(): Promise<Session | null> {
  const token = await sessionToken();
  return token ? findSession(hashToken(token)) : null;
}

/**
 * 页面里用：读取登录状态，没登录时返回 null，不跳转。
 * 和 requireSession 一样必须放在 Suspense 边界里面调用。
 */
export async function peekSession(): Promise<Session | null> {
  "use cache: private";
  cacheLife({ stale: 300 });

  return getSession();
}

/**
 * 页面里用：没登录就跳转到登录页。
 * 必须放在 Suspense 边界里面调用，因为读 cookie 要等到请求进来。
 */
export async function requireSession(): Promise<Session> {
  "use cache: private";
  cacheLife({ stale: 300 });

  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/**
 * 在登录状态下做一件只关乎账号自己的事（改密码、退出所有设备）。没登录时什么都不做，按 expired 回话。
 * 涉及藏品、盒子的操作不走这儿，用 src/lib/spaces/guard.ts 的 inSpace。
 */
export async function asUser<T>(run: (session: Session) => Promise<T>, expired: T): Promise<T> {
  const session = await getSession();
  return session ? run(session) : expired;
}

/** 记下一次登录，把令牌写进 cookie。只能在服务器操作或接口里调用。 */
export async function createSession(userId: string): Promise<void> {
  const token = newToken();
  await insertSession(hashToken(token), userId);
  const seal = await sealData({ sid: token }, sealOptions());
  (await cookies()).set(SESSION_COOKIE, seal, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

/** 退出登录：数据库里的那次登录删掉，cookie 也去掉。 */
export async function destroySession(): Promise<void> {
  const token = await sessionToken();
  if (token) await deleteSession(hashToken(token));
  await forgetSession();
}

/** 只把 cookie 去掉。数据库里那次登录已经不在了的时候用（退出所有设备）。 */
export async function forgetSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
