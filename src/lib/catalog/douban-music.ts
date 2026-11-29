// 解析豆瓣音乐的榜单页。Top 250 和音乐标签页是同一个模板。
// 榜单页上就有标题、封面、歌手、发行日期、评分和评价人数，所以不用再逐个打开条目页。
// 这里只解析、不发请求，所以可以拿保存下来的页面来测。

import * as cheerio from "cheerio";
import { CATEGORIES } from "../categories/registry.ts";
import { subjectIdFromUrl, toLargeCover } from "./douban.ts";
import { sanitizeAttributes } from "./sanitize.ts";
import type { CatalogWorkInput } from "./store.ts";

/** 豆瓣音乐 Top 250 或标签页上的一张唱片。 */
export interface DoubanMusic {
  subjectId: string;
  title: string;
  // 标题后面小一号的那个名字，通常是外文名或别名
  originalTitle: string | null;
  artist: string | null;
  // 页面上的写法照原样留着，比如 2001-09-14、2005年9月24日、1973
  releaseDate: string | null;
  // 日期和流派之间的说明，比如“专辑”“Audio CD”“Import”
  descriptors: string[];
  genre: string | null;
  coverUrl: string | null;
  rating: number | null;
  votes: number | null;
  // 在 Top 250 上的名次，标签页上的没有
  rank: number | null;
  // 来自哪些标签页，比如 摇滚、民谣
  tags: string[];
}

// 按流派取时的门槛：评分和评价人数都够得上，才算得上“高分又经典”。
// 按评分排会把只有几百人评价的现场和 EP 排到最前面，所以流派页按听过的人数取，再用这两条筛一遍。
export const GENRE_MIN_RATING = 8;
export const GENRE_MIN_VOTES = 1000;

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** 页面上的数字，空着的时候是 null。 */
function toNumber(text: string): number | null {
  const trimmed = squash(text);
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isNaN(value) ? null : value;
}

const toVotes = (text: string): number | null =>
  toNumber(/(\d+)\s*人评价/.exec(text)?.[1] ?? "");

// 日期有好几种写法：2001-09-14、2005年9月24日、2008-10、1973
const looksLikeDate = (text: string | undefined) =>
  /^\d{4}([-/.]\d{1,2}([-/.]\d{1,2})?|年\d{1,2}(月\d{1,2}日?)?)?$/.test(text ?? "");

/**
 * “周杰伦 / 2001-09-14 / 专辑 / CD / 流行”这样的一行。
 * 第一段是歌手，最后一段是流派，中间夹着的说明长短不一，有的没有日期。
 */
export function splitMusicInfo(
  line: string,
): Pick<DoubanMusic, "artist" | "releaseDate" | "descriptors" | "genre"> {
  const parts = line.split("/").map(squash).filter(Boolean);
  const rest = parts.slice(1);
  const releaseDate = looksLikeDate(rest[0]) ? (rest.shift() ?? null) : null;
  return {
    artist: parts[0] ?? null,
    releaseDate,
    genre: rest.pop() ?? null,
    descriptors: rest,
  };
}

/**
 * Top 250 或标签页的一页，一页 20 或 25 张。
 * Top 250 上的名次取榜单自己的编号；页面上没有编号时，按这一页从第几条开始数。
 */
export function parseMusicListPage(
  html: string,
  { start = 0, tag = null }: { start?: number; tag?: string | null } = {},
): DoubanMusic[] {
  const $ = cheerio.load(html);
  return $("tr.item")
    .map((index, element) => {
      const row = $(element);
      const link = row.find("a.nbg").first();
      const heading = row.find(".pl2 a").first();
      // 榜单自己给每一条编了号，写在链接上（i:'99'），名次就是它加一。
      // 榜单偶尔会空掉一个位置，按行数去数会错位，所以有编号就用编号。
      const listedAt = /i:'(\d+)'/.exec(row.html() ?? "")?.[1];
      return {
        subjectId: subjectIdFromUrl(link.attr("href")) ?? "",
        // 标题是链接自己的文字，外文名在一个小一号的 span 里
        title: squash(heading.contents().filter((__, node) => node.type === "text").text()),
        originalTitle: squash(heading.find("span").first().text()) || null,
        ...splitMusicInfo(squash(row.find("p.pl").text())),
        coverUrl: toLargeCover(link.find("img").first().attr("src") ?? null),
        rating: toNumber(row.find(".rating_nums").text()),
        votes: toVotes(row.find(".star").text()),
        rank: tag ? null : listedAt ? Number(listedAt) + 1 : start + index + 1,
        tags: tag ? [tag] : [],
      };
    })
    .get()
    .filter((music) => music.subjectId !== "" && music.title !== "");
}

/** 按流派取的时候，评分和评价人数都够得上的才要。 */
export function isClassic(music: DoubanMusic): boolean {
  return (
    (music.rating ?? 0) >= GENRE_MIN_RATING && (music.votes ?? 0) >= GENRE_MIN_VOTES
  );
}

/**
 * 同一张唱片在 Top 250 和几个标签页上都出现了：合成一条。
 * 资料以新读到的为准，名次和标签都留着。
 */
export function mergeMusic(previous: DoubanMusic | undefined, next: DoubanMusic): DoubanMusic {
  if (!previous) return next;
  return {
    ...next,
    originalTitle: next.originalTitle ?? previous.originalTitle,
    artist: next.artist ?? previous.artist,
    releaseDate: next.releaseDate ?? previous.releaseDate,
    descriptors: next.descriptors.length > 0 ? next.descriptors : previous.descriptors,
    genre: next.genre ?? previous.genre,
    coverUrl: next.coverUrl ?? previous.coverUrl,
    rating: next.rating ?? previous.rating,
    votes: next.votes ?? previous.votes,
    rank: next.rank ?? previous.rank,
    tags: [...new Set([...previous.tags, ...next.tags])],
  };
}

// 旧资料里存着的标签和名次
const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const numberOf = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** 一张唱片映射成唱片类别的作品。 */
export function toMusicWork(music: DoubanMusic): CatalogWorkInput {
  const raw = {
    title: music.title,
    originalTitle: music.originalTitle,
    artist: music.artist,
    releaseDate: music.releaseDate,
    descriptors: music.descriptors,
    genre: music.genre,
    tags: music.tags,
    rating: music.rating,
    votes: music.votes,
    rank: music.rank,
    subjectUrl: `https://music.douban.com/subject/${music.subjectId}/`,
    coverUrl: music.coverUrl,
  };
  return {
    category: "music",
    title: music.title,
    attributes: sanitizeAttributes({ artist: music.artist }, CATEGORIES.music, "work"),
    popularity: music.votes,
    source: "douban-music",
    externalId: music.subjectId,
    coverUrl: music.coverUrl,
    raw,
    // 之前导过、这次只读到榜单的某一边时（比如重跑了 Top 250、没带流派）：
    // 流派标签累加，这次没有名次就留原来的
    mergeRaw: (previous) => ({
      ...raw,
      tags: [...new Set([...stringsOf(previous.tags), ...music.tags])],
      rank: music.rank ?? numberOf(previous.rank),
    }),
  };
}
