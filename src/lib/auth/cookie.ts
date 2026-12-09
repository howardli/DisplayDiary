// 登录状态 cookie 的名字和保留多久。src/proxy.ts 也从这儿拿名字：它只看有没有这个 cookie，不解开。

export const SESSION_COOKIE = "dd_session";

// 登录状态保留 30 天，单位是秒。
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
