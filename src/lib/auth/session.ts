import "server-only";
// 登录状态的读取和写入。只能在服务器端使用。
import { cacheLife } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sealData, unsealData } from "iron-session";
import { SESSION_COOKIE, SESSION_TTL_SECONDS } from "./cookie.ts";

export interface Session {
  loggedIn: true;
}

function sessionPassword() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "SESSION_SECRET 没有配置，或者不足 32 位。请参照 .env.example 设置。",
    );
  }
  return secret;
}

/**
 * 读取登录状态，没登录时返回 null。
 * 服务器操作和接口里用这个，由调用方决定怎么拒绝未登录的请求。
 */
export async function getSession(): Promise<Session | null> {
  const seal = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!seal) return null;

  // cookie 过期、被改过或者密钥换了，这里都会得到空对象。
  const data = await unsealData<Partial<Session>>(seal, {
    password: sessionPassword(),
    ttl: SESSION_TTL_SECONDS,
  });
  return data.loggedIn === true ? { loggedIn: true } : null;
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

/** 写入登录状态。只能在服务器操作或接口里调用。 */
export async function createSession() {
  const seal = await sealData({ loggedIn: true }, {
    password: sessionPassword(),
    ttl: SESSION_TTL_SECONDS,
  });
  (await cookies()).set(SESSION_COOKIE, seal, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
}
