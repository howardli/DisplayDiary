// 认出贴过来的一段文字里的豆瓣链接：是书的还是唱片的条目，编号是多少。
// 搜索框在浏览器里就要认（贴上来马上给出“从豆瓣收录”的那一行），服务器接口也要认，
// 所以这里只用手写的规则，不依赖 cheerio 那些只能在服务器端用的东西。

export type DoubanKind = "book" | "music";

/**
 * 豆瓣上能收录的是哪几个模板，各在豆瓣站内搜索里算哪一类（1001 是书籍、1003 是音乐）。
 * 这是豆瓣这个来源自己认的，只写在这一张表里，键是模板的编号。游戏没有联网的来源，不在表里。
 */
const ON_DOUBAN: Record<DoubanKind, string> = { book: "1001", music: "1003" };

/** 这个模板的作品能不能从豆瓣收录：表里有的才能。 */
export const onDouban = (templateId: string | null | undefined): templateId is DoubanKind =>
  typeof templateId === "string" && Object.hasOwn(ON_DOUBAN, templateId);

/**
 * 豆瓣站内搜索的地址。目录里没有的书和唱片，去豆瓣找到它的条目页，再把地址贴回来收录（见 parseDoubanLink）。
 * 模板说明是书还是唱片的，就只搜那一类；添加页跨着类别搜，不加模板就搜全部。
 */
export function doubanSearchUrl(query: string, templateId?: string | null): string {
  const search = new URLSearchParams();
  if (onDouban(templateId)) search.set("cat", ON_DOUBAN[templateId]);
  search.set("q", query.trim().slice(0, 100));
  return `https://www.douban.com/search?${search}`;
}

/** 一个豆瓣的条目。书除了按条目编号，也可以按 ISBN 给（豆瓣会跳到条目页）。 */
export type DoubanLink =
  | { kind: DoubanKind; subjectId: string }
  | { kind: "book"; isbn: string };

export type DoubanLinkParse =
  | { ok: true; link: DoubanLink }
  // 是豆瓣的地址，但不是书或唱片的条目页，比如电影、书单、搜索页
  | { ok: false; reason: "unsupported" }
  // 根本不是豆瓣的地址，当成普通的搜索词
  | { ok: false; reason: "not_douban" };

// 一段文字里的豆瓣地址。前面可以没有 https://，周围可以有别的字（从应用里复制出来时常带着标题）。
// 前面那个断言是为了不把 notdouban.com 这种当成豆瓣
const DOUBAN_URL =
  /(?:https?:\/\/)?(?<![\w.-])(?:[a-z0-9-]+\.)*douban\.com\/[^\s"'<>（）「」『』《》【】，。；、！？]*/i;

// 子域名就说明了是哪一类的
const KIND_BY_HOST: Record<string, DoubanKind> = {
  "book.douban.com": "book",
  "music.douban.com": "music",
};

const NOT_DOUBAN: DoubanLinkParse = { ok: false, reason: "not_douban" };
const UNSUPPORTED: DoubanLinkParse = { ok: false, reason: "unsupported" };

/**
 * 把一段可能是地址的文字当成地址来读。
 * 没有协议的补上 https，这样 book.douban.com 才不会被当成路径；
 * 只有一段路径的（应用里复制出来的 uri 参数，/book/2567618/）当成豆瓣上的。
 */
function toUrl(text: string): URL | null {
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
    ? text
    : text.startsWith("/")
      ? `https://douban.com${text}`
      : `https://${text}`;
  try {
    return new URL(full);
  } catch {
    return null;
  }
}

/**
 * 这段文字里有没有豆瓣的书或唱片的条目链接。有就给出它是哪一类、编号是多少。
 *
 * 认得的写法：
 *   https://book.douban.com/subject/2567618/
 *   https://book.douban.com/isbn/9787536692930/   或 978-7-5366-9293-0（带不带分隔符都行）
 *   https://music.douban.com/subject/1406522/
 *   https://m.douban.com/music/subject/1406522/          手机网页
 *   https://www.douban.com/doubanapp/dispatch?uri=/book/2567618/   从应用里复制出来的，真正的地址在 uri 里
 * 后面带着别的参数（?icn=…、/reviews）没关系。
 */
export function parseDoubanLink(text: string): DoubanLinkParse {
  const found = DOUBAN_URL.exec(text);
  if (!found) return NOT_DOUBAN;

  let url = toUrl(found[0]);
  if (!url) return NOT_DOUBAN;
  // 从应用里复制出来的是个跳转地址，条目的地址在 uri 参数里
  if (url.pathname.startsWith("/doubanapp/dispatch")) {
    const inner = url.searchParams.get("uri");
    if (!inner) return UNSUPPORTED;
    url = toUrl(inner);
    if (!url) return UNSUPPORTED;
  }

  const kind = KIND_BY_HOST[url.hostname] ?? /^\/(book|music)\//.exec(url.pathname)?.[1];
  const subjectId =
    /\/subject\/(\d+)/.exec(url.pathname)?.[1] ??
    // 应用里的地址不带 subject 这一段：/book/2567618/
    (kind ? new RegExp(`/${kind}/(\\d+)(?:/|$)`).exec(url.pathname)?.[1] : undefined);
  if (kind && subjectId) return { ok: true, link: { kind, subjectId } };

  const isbn = /\/isbn\/([0-9Xx-]{10,17})/.exec(url.pathname)?.[1]?.replace(/-/g, "");
  if (isbn && (kind === "book" || url.hostname === "book.douban.com")) {
    return { ok: true, link: { kind: "book", isbn } };
  }
  return UNSUPPORTED;
}
