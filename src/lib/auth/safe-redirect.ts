/**
 * 是不是站内的路径：以 / 开头，但不是 // 或 /\ 开头的（浏览器会把那两种当成别的网站的地址）。
 * 只认站内的，防止有人把带 next 参数的登录链接发给别人，把人带到别的网站。
 */
export function isSitePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\")
  );
}

/** 登录后要跳回去的地址：站内的路径原样回去，别的一律回首页。 */
export function safeNextPath(value: unknown): string {
  return isSitePath(value) ? value : "/";
}
