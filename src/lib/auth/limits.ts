import "server-only";
// 限流的几步：登录前占一次尝试、先看邮箱是不是被拦着、记一次失败、发邮件前占额度，还有怎么认出发请求的人的地址。
// 规矩（谁、多长时间里最多几次）在 throttle.ts，这里只管记数和判断。只能在服务器端使用。
import { headers } from "next/headers";
import { bumpThrottle, deleteThrottles } from "./mutations.ts";
import { readThrottles } from "./queries.ts";
import {
  failureMinutes,
  fullMinutes,
  LOGIN_EMAIL_LIMITS,
  LOGIN_IP_LIMIT,
  lockMinutes,
  loginEmailKeys,
  loginIpKey,
  MAIL_EMAIL_LIMIT,
  MAIL_GLOBAL_KEY,
  MAIL_GLOBAL_LIMIT,
  MAIL_IP_LIMIT,
  mailEmailKey,
  mailIpKey,
  refusalMinutes,
} from "./throttle.ts";

/**
 * 发请求的人的地址：反向代理（Nginx、Caddy 这些）把它写在 X-Real-IP 或者追加在 X-Forwarded-For 末尾，
 * 所以应用要放在会写这两个头的代理后面（见 README）。都没有时是 unknown，大家共用一份按来源记的额度。
 * 取 X-Forwarded-For 最右端那一段（代理追加的真实对端），而不是客户端可伪造的最左端。
 */
export async function clientIp(): Promise<string> {
  const requestHeaders = await headers();
  const forwarded = requestHeaders
    .get("x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .at(-1);
  return requestHeaders.get("x-real-ip")?.trim() || forwarded || "unknown";
}

/** 登录之前先占一次这个来源的尝试（对错都算）。超了就交回要等几分钟，没超是 0。 */
export async function takeLoginAttempt(ip: string): Promise<number> {
  const state = await bumpThrottle(loginIpKey(ip), LOGIN_IP_LIMIT);
  return refusalMinutes(LOGIN_IP_LIMIT, state, Date.now());
}

/** 这个邮箱是不是正被拦着（登录失败太多）。拦着就交回要等几分钟，没拦着是 0。 */
export async function loginLockMinutes(email: string): Promise<number> {
  const states = await readThrottles(loginEmailKeys(email));
  return lockMinutes(states, Date.now());
}

/** 记一次登录失败。这之后被拦着就交回要等几分钟，没拦着是 0。 */
export async function noteLoginFailure(email: string): Promise<number> {
  const keys = loginEmailKeys(email);
  const states = await Promise.all(
    keys.map((key, level) => bumpThrottle(key, LOGIN_EMAIL_LIMITS[level])),
  );
  return failureMinutes(states, Date.now());
}

/** 登录成功（或者走邮件把密码重设了）之后，把这个邮箱的失败记录清掉。 */
export async function clearLoginFailures(email: string): Promise<void> {
  await deleteThrottles(loginEmailKeys(email));
}

/**
 * 发邮件之前先占额度：按来源、按收件邮箱各占一次，再看全站那一份是不是用完了。
 * 超了就交回要等几分钟，没超是 0。
 * 全站那一份不在这儿占，真的要发信了才占（见 takeGlobalMail）：
 * 不然拿一堆没注册的邮箱来申请找回密码，一封信都不发就能把全站的额度用光。
 */
export async function takeMailBudget(ip: string, email: string): Promise<number> {
  const now = Date.now();
  const [ipState, emailState, [globalState]] = await Promise.all([
    bumpThrottle(mailIpKey(ip), MAIL_IP_LIMIT),
    bumpThrottle(mailEmailKey(email), MAIL_EMAIL_LIMIT),
    readThrottles([MAIL_GLOBAL_KEY]),
  ]);
  return Math.max(
    refusalMinutes(MAIL_IP_LIMIT, ipState, now),
    refusalMinutes(MAIL_EMAIL_LIMIT, emailState, now),
    fullMinutes(MAIL_GLOBAL_LIMIT, globalState, now),
  );
}

/** 真的要发一封信了，占一次全站的额度。超了就交回要等几分钟，没超是 0。 */
export async function takeGlobalMail(): Promise<number> {
  const state = await bumpThrottle(MAIL_GLOBAL_KEY, MAIL_GLOBAL_LIMIT);
  return refusalMinutes(MAIL_GLOBAL_LIMIT, state, Date.now());
}
