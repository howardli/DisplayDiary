// 解析豆瓣读书的页面。榜单页（Top 250、标签页）列出条目，条目页有作者、出版社、ISBN 和封面。
// 这里只解析、不发请求，所以可以拿保存下来的页面来测。

import * as cheerio from "cheerio";
import { normalizeDate } from "../partial-date.ts";
import { BUILT_IN, FORMAT_KEY } from "../templates/registry.ts";
import { sanitizeAttributes } from "./sanitize.ts";

/** 榜单页上的一条，只有编号、书名和封面。豆列（书单）上的还带着评分和评价人数。 */
export interface DoubanListing {
  subjectId: string;
  title: string;
  coverUrl: string | null;
  rating?: number | null;
  votes?: number | null;
}

/** 一条豆瓣条目，也就是一个具体的版本。 */
export interface DoubanBook {
  subjectId: string;
  title: string;
  author: string | null;
  translator: string | null;
  publisher: string | null;
  // 出版时间，整理成规范的写法：2019、2019-10、2019-10-05（见 publishDateOf）。
  // 以前是只记年的数字（出版年份），月日丢了；现在完整的日期也记在原始资料里
  publishDate: string | null;
  isbn: string | null;
  // 已经换成了类别字段里的取值，比如 paperback；没见过的装帧照原样留着
  binding: string | null;
  coverUrl: string | null;
  rating: number | null;
  // 评价人数，当作热度
  votes: number | null;
  // 是从条目页上读到的。榜单页上读到的只有编号、书名和封面，没有这一项：那一点资料不拿去改已经导过的条目
  fromSubject?: true;
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** 把一串名字合成一个字段，比如三位译者。 */
const joinNames = (value: string) =>
  value
    .split(/\s*\/\s*/)
    .map(squash)
    .filter(Boolean)
    .join("、");

/** 条目地址里的编号，不是条目地址时返回 null。 */
export function subjectIdFromUrl(url: string | null | undefined): string | null {
  return /\/subject\/(\d+)/.exec(url ?? "")?.[1] ?? null;
}

/** 封面地址里的尺寸换成大图。别的网站的地址原样返回。 */
export function toLargeCover(url: string | null): string | null {
  return url?.replace(/\/view\/subject\/[^/]+\//, "/view/subject/l/") ?? null;
}

/** 榜单页，Top 250 和标签页都认。 */
export function parseListPage(html: string): DoubanListing[] {
  const $ = cheerio.load(html);
  // Top 250 每条是一个 tr.item，标签页是 li.subject-item，里面的结构差不多
  const rows = $("tr.item").length > 0 ? $("tr.item") : $("li.subject-item");
  return rows
    .map((_, row) => ({
      subjectId: subjectIdFromUrl($(row).find("a.nbg").first().attr("href")) ?? "",
      title: squash($(row).find("a[title]").first().attr("title") ?? ""),
      // 榜单上只有小图
      coverUrl: toLargeCover($(row).find("img").first().attr("src") ?? null),
    }))
    .get()
    .filter((item) => item.subjectId !== "" && item.title !== "");
}

/**
 * 条目页。编号由调用方给，页面上不一定能可靠地读出来。
 * 这不是一本书的条目页（比如被拦住了）时返回 null。
 */
export function parseSubjectPage(html: string, subjectId: string): DoubanBook | null {
  const $ = cheerio.load(html);
  const main = squash($('h1 span[property="v:itemreviewed"]').text());
  if (!main) return null;
  const subtitle = squash($("h1 span.sub").text());

  // #info 里一行一项，写法有两种：“作者: 张三”和“出版社: 某社”，标签有的在里面带着冒号。
  // 先把换行换成记号再取文字，这样一项里的多个作者不会被源码里的换行拆开。
  const lines = cheerio
    .load(($("#info").html() ?? "").replace(/<br\s*\/?>/gi, "\uE000"))("body")
    .text()
    .split("\uE000")
    .map(squash)
    .filter(Boolean);

  const info: Record<string, string> = {};
  let label: string | null = null;
  for (const line of lines) {
    const match = /^([A-Za-z\u4e00-\u9fa5]{1,6})\s*[:：]\s*(.*)$/.exec(line);
    if (match) {
      label = match[1];
      info[label] = joinNames(match[2]);
    } else if (label) {
      // 没有标签的行是上一项的延续，比如多位作者各占一行
      info[label] = info[label] ? `${info[label]}、${line}` : line;
    }
  }

  return {
    subjectId,
    title: subtitle ? `${main} : ${subtitle}` : main,
    // 没有作者时用编者，总比空着好认
    author: info["作者"] ?? info["编者"] ?? null,
    translator: info["译者"] ?? null,
    publisher: info["出版社"] ?? null,
    publishDate: publishDateOf(info["出版时间"] ?? info["出版年"]),
    isbn: normalizeIsbn(info["ISBN"]),
    // 已经换成了类别字段里的取值，比如 paperback；写法归不到一起的当作没有
    binding: info["装帧"] ? normalizeBinding(info["装帧"]) : null,
    // 两个地址通常一样，优先用 og:image，有些页面的大图链接是别的用途
    coverUrl:
      $('meta[property="og:image"]').attr("content") ??
      $("#mainpic a.nbg").attr("href") ??
      null,
    // 还没人评分时页面上是空的，不能当成 0 分
    rating: toNumber($("strong.rating_num").text()),
    votes: toNumber($('span[property="v:votes"]').text()),
    fromSubject: true,
  };
}

/** 页面上的数字，空着的时候是 null。 */
function toNumber(text: string): number | null {
  const trimmed = squash(text);
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isNaN(value) ? null : value;
}

// 装帧的写法换成模板里的取值。前后排着的是先后：先认少见的（毛边、特装），再认常见的（精装、平装）；
// 只写了“限量”的才算限量，精装限量版还是精装。
const BINDINGS: readonly (readonly [RegExp, string])[] = [
  [/毛边|毛邊|deckle|uncut/i, "deckle"],
  [/特装|特裝|特别版|特別版|特别纪念版|豪华|豪華|special|deluxe|collectors?/i, "special"],
  [/精装|精裝|硬皮|硬面|硬壳|硬殼|布面|皮面|hard\s?cover|hardback|library binding|leather/i, "hardcover"],
  [/平[装裝]|[简簡][装裝]|软皮|軟皮|soft\s?cover|paper\s?back|softback|平版包装/i, "paperback"],
  [/限量|限定|limited|numbered/i, "limited"],
];

/**
 * 豆瓣上的装帧是自由填写的，写法很杂：“平装16开”“精裝（有2024年5月2印本）”“平装、精装”“Mass Market Paperback”。
 * 这里归到模板里的五种装帧上（见 BUILT_IN.book 的 binding）。
 * 括号、顿号、加号后面的（开本、第几次印刷、另一种装帧）不算；只写了开本、开本大小（32开、B6、コミック）的不是装帧，当作没有。
 * 盒装、套装模板里没有对应的取值，这个字段允许自己填，归成这两种写法留着。
 */
export function normalizeBinding(label: string): string | null {
  const text = label.split(/[（(、，,+＋]/)[0].trim();
  const known = BINDINGS.find(([pattern]) => pattern.test(text));
  if (known) return known[1];
  if (/盒装|盒裝|box/i.test(text)) return "盒装";
  if (/套装|套裝|\bset\b/i.test(text)) return "套装";
  return null;
}

/** ISBN 只留下数字和末尾的 X。位数不对的当作没有。 */
export function normalizeIsbn(text: string | null | undefined): string | null {
  const digits = (text ?? "").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (digits.length === 13 && /^97[89]/.test(digits)) return digits;
  if (digits.length === 10) return digits;
  return null;
}

/**
 * 页面上的出版时间，整理成规范的写法：2019、2019-10、2019-10-05（见 src/lib/partial-date.ts 的 normalizeDate），
 * 同唱片的发行时间。整理不出来、后面还带着别的字的（“2004年2月第1版”），取第一个像年份的四位数，只留那一年。
 */
export function publishDateOf(text: string | null | undefined): string | null {
  const date = normalizeDate(text);
  if (date !== null) return date;
  return /(?<!\d)(1[5-9]\d{2}|20\d{2})(?!\d)/.exec(text ?? "")?.[1] ?? null;
}

// 比较书名用的“长相”键在 title-keys.ts 里；这里再导出一次，导入脚本原来就是从这儿拿的
export { normalizeKey } from "./title-keys.ts";

/** 一条豆瓣条目映射成书籍类别的作品层和版本层。缺的字段不会出现在结果里。 */
export function toBookAttributes(book: DoubanBook) {
  return {
    work: sanitizeAttributes({ author: book.author }, BUILT_IN.book, "work"),
    edition: sanitizeAttributes(
      {
        [FORMAT_KEY]: "physical",
        publisher: book.publisher,
        translator: book.translator,
        publishDate: book.publishDate,
        isbn: book.isbn,
        binding: book.binding,
      },
      BUILT_IN.book,
      "edition",
    ),
  };
}
