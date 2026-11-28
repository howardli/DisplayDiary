// 解析豆瓣的豆列，也就是用户整理的清单。书单和片单是同一个模板：
// 每一条带着条目链接、封面、评分、评价人数，还有几行说明
// （书是作者、出版社、出版时间；电影是导演、主演、类型、国家、年份）。
// 所以片单用不着再逐个打开条目页，那一页已经被豆瓣拦住了。
// 这里只解析、不发请求，可以拿保存下来的页面来测。

import * as cheerio from "cheerio";
import { normalizeKey, subjectIdFromUrl } from "./douban.ts";

// 豆列一页 25 条
export const DOULIST_PAGE_SIZE = 25;

/** 豆列里的一条。 */
export interface DoubanListItem {
  subjectId: string;
  title: string;
  coverUrl: string | null;
  rating: number | null;
  // 评价人数
  votes: number | null;
  // 说明区的几行，键是标签，比如“导演”“作者”，值是标签后面的文字
  facts: Record<string, string>;
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** 一段网页源码里的文字。 */
const textOf = (html: string) => squash(cheerio.load(`<body>${html}</body>`)("body").text());

/** 页面上的数字，空着或者不是数字时是 null。 */
function toNumber(text: string | undefined): number | null {
  if (!text || text.trim() === "") return null;
  const value = Number(text);
  return Number.isNaN(value) ? null : value;
}

/** 豆列的第 start 条开始的那一页。sort=seq 是按收录的先后，书单和片单都是按评分从高到低收的。 */
export function doulistPageUrl(id: string, start: number): string {
  return `https://www.douban.com/doulist/${id}/?start=${start}&sort=seq&playable=0&sub_type=`;
}

/** 条目地址里的编号。豆瓣的跳转链接里地址是编码过的，先解开再找。 */
export function subjectIdFromAnyUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const direct = subjectIdFromUrl(url);
  if (direct) return direct;
  try {
    return subjectIdFromUrl(decodeURIComponent(url));
  } catch {
    return null;
  }
}

/** 清单一共有多少条，页面上写着“全部(648)”。读不出来时是 null。 */
export function parseDoulistTotal(html: string): number | null {
  const text = cheerio.load(html)("body").text().replace(/\s+/g, " ");
  return toNumber(/全部\s*\((\d+)\)/.exec(text)?.[1]);
}

/**
 * 一页豆列。被拦截或者页面变了时返回空数组。
 * 还没人评价的条目，评分和评价人数都是 null。
 */
export function parseDoulistPage(html: string): DoubanListItem[] {
  const $ = cheerio.load(html);
  return $("div.doulist-item")
    .map((_, element) => {
      const item = $(element);
      const facts: Record<string, string> = {};
      for (const line of (item.find(".abstract").html() ?? "").split(/<br\s*\/?>/i)) {
        const match = /^([^:：]{1,12})\s*[:：]\s*(.*)$/.exec(textOf(line));
        if (match) facts[match[1]] = match[2];
      }
      return {
        subjectId: subjectIdFromAnyUrl(item.find(".post a").first().attr("href")) ?? "",
        // 标题前面有一个表示“可以播放”的小图标，取文字时把它去掉
        title: squash(
          item
            .find(".title a")
            .first()
            .clone()
            .children("img")
            .remove()
            .end()
            .text(),
        ),
        coverUrl: item.find(".post img").first().attr("src") ?? null,
        rating: toNumber(item.find(".rating_nums").first().text()),
        votes: toNumber(/(\d+)\s*人评价/.exec(item.find(".rating").first().text())?.[1]),
        facts,
      };
    })
    .get()
    .filter((entry) => entry.subjectId !== "" && entry.title !== "");
}

/**
 * 同名的几条只留评价人数最多的那个。
 * 同一部作品在清单里常常有好几个版本，评价的人最多的那一个多半是最常见的一版；
 * 对片单来说，这样也省得同一部电影导两遍。
 */
export function keepMostRated<T extends { title: string; votes?: number | null }>(
  items: T[],
): T[] {
  const kept = new Map<string, T>();
  for (const item of items) {
    const key = normalizeKey(item.title);
    const previous = kept.get(key);
    if (!previous || (item.votes ?? 0) > (previous.votes ?? 0)) kept.set(key, item);
  }
  return [...kept.values()];
}

/** 清单上显示的评分和评价人数都够得上门槛的才要。门槛是 0 或者没给就不管这一项。 */
export function passesThreshold(
  item: { rating?: number | null; votes?: number | null },
  { minRating = 0, minVotes = 0 }: { minRating?: number; minVotes?: number },
): boolean {
  return (item.rating ?? 0) >= minRating && (item.votes ?? 0) >= minVotes;
}
