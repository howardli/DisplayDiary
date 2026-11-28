// 解析豆瓣读书的页面。榜单页（Top 250、标签页）列出条目，条目页有作者、出版社、ISBN 和封面。
// 这里只解析、不发请求，所以可以拿保存下来的页面来测。

import * as cheerio from "cheerio";
import { CATEGORIES, FORMAT_KEY, findField } from "../categories/registry.ts";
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
  publishYear: number | null;
  isbn: string | null;
  // 已经换成了类别字段里的取值，比如 paperback；没见过的装帧照原样留着
  binding: string | null;
  coverUrl: string | null;
  rating: number | null;
  // 评价人数，当作热度
  votes: number | null;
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
    publishYear: parsePublishYear(info["出版时间"] ?? info["出版年"]),
    isbn: normalizeIsbn(info["ISBN"]),
    binding: info["装帧"] ? bindingValue(info["装帧"]) : null,
    // 两个地址通常一样，优先用 og:image，有些页面的大图链接是别的用途
    coverUrl:
      $('meta[property="og:image"]').attr("content") ??
      $("#mainpic a.nbg").attr("href") ??
      null,
    // 还没人评分时页面上是空的，不能当成 0 分
    rating: toNumber($("strong.rating_num").text()),
    votes: toNumber($('span[property="v:votes"]').text()),
  };
}

/** 页面上的数字，空着的时候是 null。 */
function toNumber(text: string): number | null {
  const trimmed = squash(text);
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isNaN(value) ? null : value;
}

/** 装帧的写法换成类别字段里的取值，比如“精装”换成 hardcover。 */
function bindingValue(label: string): string {
  const options = findField(CATEGORIES.book, "edition", "binding")?.options ?? [];
  return options.find((option) => option.label === label)?.value ?? label;
}

/** ISBN 只留下数字和末尾的 X。位数不对的当作没有。 */
export function normalizeIsbn(text: string | null | undefined): string | null {
  const digits = (text ?? "").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (digits.length === 13 && /^97[89]/.test(digits)) return digits;
  if (digits.length === 10) return digits;
  return null;
}

/** 从“2008-12”“1993年3月”这样的写法里取出年份。 */
export function parsePublishYear(text: string | null | undefined): number | null {
  const year = /(?<!\d)(1[5-9]\d{2}|20\d{2})(?!\d)/.exec(text ?? "")?.[1];
  return year ? Number(year) : null;
}

/** 比较书名、作者时用：忽略大小写、空白和标点。 */
export function normalizeKey(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** 一条豆瓣条目映射成书籍类别的作品层和版本层。缺的字段不会出现在结果里。 */
export function toBookAttributes(book: DoubanBook) {
  return {
    work: sanitizeAttributes({ author: book.author }, CATEGORIES.book, "work"),
    edition: sanitizeAttributes(
      {
        [FORMAT_KEY]: "physical",
        publisher: book.publisher,
        translator: book.translator,
        publishYear: book.publishYear,
        isbn: book.isbn,
        binding: book.binding,
      },
      CATEGORIES.book,
      "edition",
    ),
  };
}
