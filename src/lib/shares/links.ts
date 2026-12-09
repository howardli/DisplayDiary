// 分享链接的网址：公开页在哪个路径下、令牌长什么样。纯计算，浏览器和服务器都用：
// 详情页上拼出要复制的链接，公开页和图片接口认令牌，src/proxy.ts 放行这个路径。

/** 公开页所在的路径，后面跟着令牌。 */
export const SHARE_PREFIX = "/s/";

// 令牌是 newToken()（src/lib/auth/token.ts）给的：32 字节的随机数，写成 base64url 正好 43 位。
// 这里只认它的样子，不引那个文件：那个要用在服务器上跑的 node:crypto。
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** 是不是一个令牌的样子。不是的就不用去库里找了。 */
export const isShareToken = (value: string): boolean => TOKEN.test(value);

/** 一件藏品的公开页在站内的地址。token 是链接里的令牌。 */
export function sharePath(token: string): string {
  return `${SHARE_PREFIX}${token}`;
}
