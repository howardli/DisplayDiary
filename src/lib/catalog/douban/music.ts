// 解析豆瓣音乐的页面：榜单页（Top 250 和标签页是同一个模板）和条目页，读出来是一条条的 DoubanMusic。
// 榜单页只用来列出候选和取名次；每张唱片的资料都从它的条目页读，那一页每一项有自己的标签，还多出出版者、条形码、曲目这些。
// 这里只解析、不发请求，所以可以拿保存下来的页面来测。
// 榜单那一行里哪一段是流派、哪一段是说明见 douban/music-genre.ts；读出来的条目怎么写进目录见 douban/music-release.ts。
// 一个条目就是一个作品、一个版本，目录里的唱片不归并（见 store/subjects.ts）。
import * as cheerio from "cheerio";
import { normalizeDate } from "../../core/partial-date.ts";
import { squash, toNumber } from "../../core/text.ts";
import { subjectIdFromUrl, toLargeCover } from "./book.ts";
import { openBrackets, sortGenre, splitLine } from "./music-genre.ts";

/** 豆瓣音乐 Top 250、标签页或条目页上的一张唱片。 */
export interface DoubanMusic {
  subjectId: string;
  title: string;
  // 标题后面小一号的那个名字，通常是外文名或别名。条目页上写在“又名”里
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
  // 在 Top 250 上的名次，标签页和条目页上的没有
  rank: number | null;
  // 来自哪些标签页，比如 摇滚、民谣。条目页上读不到
  tags: string[];
  // 以下几项只有条目页上才有，榜单页上是 undefined
  label?: string | null;
  barcode?: string | null;
  // 唱片数
  discs?: number | null;
  // 条形码旁边那一行 ISRC(中国)
  isrc?: string | null;
  // “其他版本”里链到的条目（页面上只列出几个），和这张专辑在豆瓣的编号（/albums/<编号>/）。没人关联过时是 null。
  // 两样只记在版本的原始资料里，界面上不显示，导入时也不拿它归并
  otherVersions?: string[];
  albumId?: string | null;
  // 曲目，每首一行，照页面上的先后；分碟的标题（CD1：）也占一行
  tracks?: string[];
  // 简介的全文
  summary?: string | null;
  // 是从条目页上读到的。榜单页上没有这一项
  fromSubject?: true;
}

// 按流派取时的门槛：评分和评价人数都够得上，才算得上“高分又经典”。
// 按评分排会把只有几百人评价的现场和 EP 排到最前面，所以流派页按听过的人数取，再用这两条筛一遍。
export const GENRE_MIN_RATING = 8;
export const GENRE_MIN_VOTES = 1000;
const toVotes = (text: string): number | null =>
  toNumber(/(\d+)\s*人评价/.exec(text)?.[1] ?? "");

// ---------- 日期 ----------

const looksLikeDate = (text: string | undefined) => normalizeDate(text) !== null;

/**
 * 切开以后的一行：第一段 first 和后面的几段 rest 里，哪是歌手、哪是发行日期、哪是说明，最后一段是流派。
 * 导入时用在榜单的那一行上（见 splitMusicInfo）；重算时用在目录里存着的歌手、日期和说明上（见 musicFromRaw）。
 * known.releaseDate 是已经认出来的发行日期（重算时库里已经有了），没有就是 null。
 *
 * 没有表演者的（合辑、原声带）这一行直接从日期开始，这时没有歌手。
 * 开头是日期、后面还有一个日期的，开头那个多半是歌手的名字（乐团 1976 的《方向感》）。
 * 当初没认出来的几样也在这儿认：切碎的日期（“10 / 2004”，月、日之间的斜杠和分隔符长得一样；
 * 或者年份被当成了整个日期，月和日留在了说明里）、
 * 留在说明里的日期（英文的写法）、括号没闭合的歌手（括号里的几位被切到了后面）。
 */
export function readParts(
  first: string | undefined,
  rest: readonly string[],
  known: { releaseDate: string | null; genre: string | null },
): Pick<DoubanMusic, "artist" | "releaseDate" | "descriptors" | "genre"> {
  const tail = [...rest];
  let head = first ?? "";

  // 歌手的括号没闭合：括号里的几位拿斜杠隔开，被切到了后面，接回去。接到闭合为止，接不完就照旧
  let open = openBrackets(head);
  if (open > 0) {
    const taken: string[] = [];
    while (open > 0 && tail.length > 0) {
      const part = tail.shift()!;
      taken.push(part);
      open += openBrackets(part);
    }
    if (open === 0) head = [head, ...taken].join(" / ");
    else tail.unshift(...taken);
  }

  // 日期里的斜杠和分隔符长得一样（“10 / 2004”“19 / 03 / 2001”），被切成了好几段：拼回去还是一个日期的话就是它
  let digits = 0;
  while (digits < tail.length && digits < 3 && /^\d{1,4}$/.test(tail[digits])) digits++;
  if (digits >= 2) {
    const joined = tail.slice(0, digits).join(" / ");
    if (looksLikeDate(joined)) tail.splice(0, digits, joined);
  }

  // 紧跟在第一段后面的那一段
  const followed = known.releaseDate ?? tail[0];
  const dateFirst = looksLikeDate(head) && !looksLikeDate(followed);
  let releaseDate = known.releaseDate;
  if (looksLikeDate(tail[0])) releaseDate ??= tail.shift()!;
  // 当初年份被当成了整个日期，月和日留在了说明里（“2004 / 07 / 23”记成了 2004，后面跟着 07、23）：接回去。
  // 只剩一个数字的不接：那多半是别的（唱片数），不是月份
  if (releaseDate !== null && /^\d{4}$/.test(squash(releaseDate)) && /^\d{1,2}$/.test(tail[0] ?? "x") && /^\d{1,2}$/.test(tail[1] ?? "x")) {
    const joined = [releaseDate, tail[0], tail[1]].join(" / ");
    if (looksLikeDate(joined)) {
      releaseDate = joined;
      tail.splice(0, 2);
    }
  }

  // 留在说明里的日期挪到发行日期上；已经有了的以原来那个为准
  const descriptors: string[] = [];
  for (const part of tail) {
    if (looksLikeDate(part)) releaseDate ??= part;
    else descriptors.push(part);
  }
  return {
    artist: dateFirst || first === undefined ? null : head,
    releaseDate: dateFirst && releaseDate === null ? head : releaseDate,
    ...sortGenre(descriptors, known.genre),
  };
}

/**
 * “周杰伦 / 2001-09-14 / 专辑 / CD / 流行”这样的一行。
 * 第一段是歌手，最后一段是流派，中间夹着的说明长短不一，有的没有日期。
 * 分隔符是前后带着空格的斜杠（见 splitLine）；一个分隔符都没找到时退回去按斜杠切，万一哪一页的写法里没有空格。
 */
export function splitMusicInfo(
  line: string,
): Pick<DoubanMusic, "artist" | "releaseDate" | "descriptors" | "genre"> {
  const parts = splitLine(line);
  const [first, ...rest] = parts.length > 1 ? parts : line.split("/").map(squash).filter(Boolean);
  return readParts(first, rest, { releaseDate: null, genre: rest.pop() ?? null });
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
 * 条目页 #info 里的一项项：标签到内容，比如“流派”到“流行”。
 * 和书的条目页一样一项占一行，但好几位表演者各占一行、标签重复出现，这时合在一起。
 */
function subjectInfo(html: string): Map<string, string> {
  const lines = cheerio
    .load(html.replace(/<br\s*\/?>/gi, "\uE000"))("body")
    .text()
    .split("\uE000")
    .map(squash)
    .filter(Boolean);
  const info = new Map<string, string>();
  for (const line of lines) {
    // 标签里可能有括号，比如“ISRC(中国)”
    const match = /^([^\s:：]{1,12})\s*[:：]\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, label, value] = match;
    if (value === "") continue;
    info.set(label, info.has(label) ? `${info.get(label)}、${value}` : value);
  }
  return info;
}

/** “其他版本”那一行：链到的条目，和“（全部）”链到的专辑页编号。页面上没有这一行时都是空的。 */
function otherVersions($: cheerio.CheerioAPI, subjectId: string): { otherVersions: string[]; albumId: string | null } {
  const links = $("#info").find("a");
  const subjects = links
    .map((_, a) => subjectIdFromUrl($(a).attr("href")))
    .get()
    .filter((id): id is string => id !== null && id !== subjectId);
  const album = links
    .map((_, a) => /\/albums\/(\d+)/.exec($(a).attr("href") ?? "")?.[1] ?? null)
    .get()
    .find((id) => id !== null);
  return { otherVersions: subjects, albumId: album ?? null };
}

/** 曲目：每首一行，照页面上的先后。分碟的标题（CD1：）没有编号，也占一行。页面上没有曲目时是 undefined。 */
function tracksOf($: cheerio.CheerioAPI): string[] | undefined {
  const lines = $(".track-list .track-items li")
    .map((_, li) => squash($(li).text()))
    .get()
    .filter(Boolean);
  return lines.length > 0 ? lines : undefined;
}

/**
 * 简介的全文：页面上长的简介折着，全文藏在 span.all 里；短的只有一段 span.short。
 * 页面上写的段落（换行）照原样留着。没有简介时是 undefined。
 */
function summaryOf($: cheerio.CheerioAPI): string | null {
  const full = $("#link-report span.all");
  const source = full.length > 0 ? full.html() ?? "" : ($("#link-report span[property='v:summary']").html() ?? "");
  const text = source
    .replace(/<br\s*\/?>/gi, "\n")
    .split("\n")
    .map((line) => squash(line))
    .filter(Boolean)
    .join("\n");
  return text || null;
}

/** 条形码只留数字和末尾的 X，和 ISBN 一样去掉分隔符。不是条形码的当作没有。 */
function normalizeBarcode(text: string | null | undefined): string | null {
  const digits = (text ?? "").replace(/[^0-9Xx]/g, "").toUpperCase();
  return /^\d{12,14}[X0-9]?$/.test(digits) ? digits : null;
}

/**
 * 唱片的条目页。编号由调用方给，页面上不一定能可靠地读出来。
 * 这不是一张唱片的条目页（比如被拦住了）时返回 null。
 * 榜单页上有的这里都有，只是没有名次和流派标签；每一项都有自己的标签，不像榜单页那样拼在一行里。
 * 还多出来出版者、条形码、唱片数、ISRC、“其他版本”、曲目和简介。
 */
export function parseMusicSubjectPage(html: string, subjectId: string): DoubanMusic | null {
  const $ = cheerio.load(html);
  // 书的条目页上标题带着 property="v:itemreviewed"，唱片的只是一个普通的 span
  const title = squash($("h1 span").first().text());
  if (!title) return null;

  const info = subjectInfo($("#info").html() ?? "");
  const get = (label: string) => info.get(label) ?? null;
  // ISRC 的标签带着地区，比如 ISRC(中国)；有几行时取第一行
  const isrcLabel = [...info.keys()].find((label) => /^ISRC/i.test(label));
  const isrc = isrcLabel ? get(isrcLabel) : null;
  return {
    subjectId,
    title,
    originalTitle: get("又名"),
    artist: get("表演者"),
    releaseDate: get("发行时间"),
    // 和榜单页上一样：专辑类型和介质
    descriptors: [info.get("专辑类型"), info.get("介质")].filter(
      (value): value is string => Boolean(value),
    ),
    genre: get("流派"),
    // 条目页上 og:image 是中图，换成大图；榜单页上只有小图，所以那边也是换了再给
    coverUrl: toLargeCover(
      $('meta[property="og:image"]').attr("content") ?? $("#mainpic a.nbg").attr("href") ?? null,
    ),
    rating: toNumber($("strong.rating_num").text()),
    votes: toNumber($('span[property="v:votes"]').text()),
    rank: null,
    tags: [],
    label: get("出版者"),
    barcode: normalizeBarcode(get("条形码")),
    discs: toNumber(get("唱片数") ?? ""),
    isrc,
    ...otherVersions($, subjectId),
    tracks: tracksOf($),
    summary: summaryOf($),
    fromSubject: true,
  };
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
