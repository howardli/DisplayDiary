// 限流的规矩：谁按什么记数、多长时间里最多几次，还有怎么看记出来的数。这里只有纯计算，配着单元测试；
// 真的去记数、判断的几步（要查库）在 limits.ts。

const MINUTE = 60_000;

/** 一条限流：多长时间（毫秒）里最多几次。窗口一到就清零，重新数。 */
export interface Limit {
  limit: number;
  ms: number;
}

/** 一个窗口此刻的样子：记了几次、什么时候清零（毫秒时间戳）。 */
export interface ThrottleState {
  count: number;
  resetAt: number;
}

/** 登录尝试按来源记，对错都算：拿着一堆邮箱挨个试的，在这里被拦住。 */
export const LOGIN_IP_LIMIT: Limit = { limit: 30, ms: 10 * MINUTE };

/** 登录失败按邮箱记。三个窗口一起记，任何一个满了就先不让试：换着来源试同一个邮箱的，在这里被拦住。 */
export const LOGIN_EMAIL_LIMITS: readonly Limit[] = [
  { limit: 5, ms: 15 * MINUTE },
  { limit: 10, ms: 60 * MINUTE },
  { limit: 20, ms: 24 * 60 * MINUTE },
];

/**
 * 发邮件（注册、找回密码共用）：按来源、按收件邮箱各记一份，免得拿它去轰炸别人的邮箱；
 * 全站再记一份，免得把发信的额度用光。
 */
export const MAIL_IP_LIMIT: Limit = { limit: 10, ms: 60 * MINUTE };
export const MAIL_EMAIL_LIMIT: Limit = { limit: 5, ms: 60 * MINUTE };
export const MAIL_GLOBAL_LIMIT: Limit = { limit: 300, ms: 60 * MINUTE };
export const MAIL_GLOBAL_KEY = "mail:global";

export const loginIpKey = (ip: string) => `login-ip:${ip}`;
export const mailIpKey = (ip: string) => `mail-ip:${ip}`;
export const mailEmailKey = (email: string) => `mail-email:${email}`;
/** 按邮箱记登录失败的三个窗口的键，顺序和 LOGIN_EMAIL_LIMITS 一样。 */
export const loginEmailKeys = (email: string) =>
  LOGIN_EMAIL_LIMITS.map((_, level) => `login-email:${level}:${email}`);

/**
 * 这个窗口是不是已经满了、还没到清零的时候：满了就不再放新的失败进来，
 * 也不用再花时间算密码（用在登录之前先看一眼）。
 */
export function isFull(limit: Limit, state: ThrottleState | undefined, now: number): boolean {
  return !!state && state.resetAt > now && state.count >= limit.limit;
}

/** 记下这一次之后是不是超了：state 是记下这一次之后的样子，超了这一次就不算数。 */
export function isOver(limit: Limit, state: ThrottleState): boolean {
  return state.count > limit.limit;
}

/** 还要等多久，向上取整成分钟。不到一分钟按一分钟算。 */
function waitMinutes(resetAt: number, now: number): number {
  return Math.max(1, Math.ceil((resetAt - now) / MINUTE));
}

/** 先看一眼的结论：窗口已经满了要等几分钟，没满是 0。 */
export function fullMinutes(limit: Limit, state: ThrottleState | undefined, now: number): number {
  return state && isFull(limit, state, now) ? waitMinutes(state.resetAt, now) : 0;
}

/** 先看一眼的结论：这个邮箱正被拦着时要等几分钟，没拦着是 0。states 和 LOGIN_EMAIL_LIMITS 一一对应。 */
export function lockMinutes(states: readonly (ThrottleState | undefined)[], now: number): number {
  let wait = 0;
  LOGIN_EMAIL_LIMITS.forEach((limit, index) => {
    wait = Math.max(wait, fullMinutes(limit, states[index], now));
  });
  return wait;
}

/** 记下一次登录失败的结论：这之后被拦着时要等几分钟，没拦着是 0。 */
export function failureMinutes(states: readonly ThrottleState[], now: number): number {
  let wait = 0;
  LOGIN_EMAIL_LIMITS.forEach((limit, index) => {
    const state = states[index];
    if (state && isOver(limit, state)) wait = Math.max(wait, waitMinutes(state.resetAt, now));
  });
  return wait;
}

/** 记下一次尝试之后的结论（按来源记的那几条用它）：这之后被拦着要等几分钟，没拦着是 0。 */
export function refusalMinutes(limit: Limit, state: ThrottleState, now: number): number {
  return isOver(limit, state) ? waitMinutes(state.resetAt, now) : 0;
}

/** 被拦住时给用户看的那句话。 */
export function throttledMessage(minutes: number): string {
  return minutes >= 60
    ? `试得太多了，请 ${Math.ceil(minutes / 60)} 小时后再试`
    : `试得太频繁了，请 ${minutes} 分钟后再试`;
}
