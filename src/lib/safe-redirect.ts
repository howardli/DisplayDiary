/**
 * 登录后要跳回去的地址。只接受站内路径，
 * 防止有人把带 next 参数的登录链接发给别人，把人带到别的网站。
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return "/";
  if (value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value.startsWith("/") ? value : "/";
}
