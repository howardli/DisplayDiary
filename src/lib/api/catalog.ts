// /api/catalog 的约定：录入时贴来一个豆瓣的书或唱片的条目链接，服务器把它收录进公共目录，答一个可以直接选用的版本。
// 这里是浏览器那一端；服务器那一端在 src/app/api/catalog/route.ts。
import type { EditionLookup } from "../items/types.ts";

/**
 * 贴了一个豆瓣的条目链接之后，/api/catalog 的回答：
 * 收进了公共目录（imported 是这次才收的，existing 是原来就有），edition 是可以直接选用的那个版本；
 * 或者没成，message 是一句说明。
 */
export type CatalogImport =
  | { status: "imported"; edition: EditionLookup; coverMissing: boolean }
  | { status: "existing"; edition: EditionLookup; coverMissing: boolean }
  // 豆瓣上没有这个条目，或者它已经不在了
  | { status: "not_found" }
  // 被豆瓣拦了（或者在歇着不去问），message 是一句说明
  | { status: "blocked"; message: string }
  // 链接不对、登录状态过期、服务器出错，message 是一句说明
  | { status: "error"; message: string };

/** 请服务器去豆瓣把这条收录进目录。服务器没答上来、网络断了，都换成一句说明。 */
export async function importFromDouban(url: string): Promise<CatalogImport> {
  let response: Response;
  try {
    response = await fetch("/api/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
  } catch {
    return { status: "error", message: "没有连上服务器，稍后再试。" };
  }
  if (response.status === 401) {
    return { status: "error", message: "登录状态已过期，请重新登录之后再贴一次。" };
  }
  const data = (await response.json().catch(() => null)) as CatalogImport | null;
  return data ?? { status: "error", message: "服务器没有答上来，稍后再试。" };
}
