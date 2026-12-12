// 网址的查询参数和站内路径：读参数、拼网址、认是不是安全的站内地址。谁也不依赖，服务器、浏览器、脚本都能加载。

/** 网址上的查询参数（Next.js 的 searchParams 就是这个样子）。 */
export type SearchParams = Record<string, string | string[] | undefined>;

/** 拼网址时页码是数字、去掉某一项时给 null，所以允许的值比 SearchParams 多两种。 */
export type UrlParams = Record<string, string | string[] | number | undefined | null>;

/** 网址上的一个参数：同名给了几个时取第一个。 */
export const firstParam = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/**
 * 把查询参数拼成网址。空值不写进去，第一页也不写页码。
 */
export function buildUrl(basePath: string, params: UrlParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    for (const item of [value].flat()) {
      const text = String(item);
      const isFirstPage = key === "page" && Number(item) === 1;
      if (text !== "" && !isFirstPage) search.append(key, text);
    }
  }
  const path = basePath || "/";
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

/**
 * 是不是站内的路径：以 / 开头，但不是 // 或 /\ 开头的（浏览器会把那两种当成别的网站的地址）。
 * 只认站内的，防止有人把带 next 参数的登录链接发给别人，或者在表单里塞别的网站的地址。
 */
export function isSitePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\")
  );
}

/** 跳转回去的地址：站内的路径原样回去，别的一律回首页。 */
export function safeNextPath(value: unknown): string {
  return isSitePath(value) ? value : "/";
}
