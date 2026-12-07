// 豆瓣怎么算把请求拦下来了。导入脚本和录入时按 ISBN 现场查书共用。
// 这里只放判断，不发请求。脚本要用 node 直接加载这个文件，所以不带只能在服务器端用的东西。

/** 豆瓣把请求当成爬虫拦下来了。 */
export class BlockedError extends Error {}

/** 页面不存在了，比如清单里收录的一个条目后来被删掉了。这不是被拦，跳过它接着做就行。 */
export class NotFoundError extends Error {}

// 被拦时会被带到这些地址，或者页面上出现这些字样
export const BLOCKED_URL = /passport\/login|accounts\.douban\.com|sec\.douban\.com|\/misc\/sorry/i;
export const BLOCKED_TEXT = /异常请求|请输入验证码|请求过于频繁|操作频繁/;

/**
 * 一个豆瓣页面的应答是不是被拦了：状态码不对、被带到登录或验证页、页面上出现“异常请求”。
 * status 传 404 之前要先当成页面不存在，那不算被拦。
 */
export function looksBlocked(status: number, landedUrl: string, html: string): boolean {
  return (
    status < 200 ||
    status >= 300 ||
    BLOCKED_URL.test(landedUrl) ||
    BLOCKED_TEXT.test(html.slice(0, 20000))
  );
}

/** 被拦时的一句说明。status 是 HTTP 状态码，landed 是最后停在的地址。 */
export function blockedMessage(status: number, landed: string): string {
  return `豆瓣拒绝了请求（状态码 ${status}，最后停在 ${landed}），看起来是被限制访问了。`;
}
