// 解析豆瓣音乐的页面：榜单页（Top 250 和标签页是同一个模板）和条目页。
// 榜单页只用来列出候选和取名次；每张唱片的资料都从它的条目页读，那一页每一项有自己的标签，还多出出版者、条形码、曲目这些。
// 一个条目是一个版本，归到哪张专辑的作品下见 music-albums.ts。
// 这里只解析、不发请求，所以可以拿保存下来的页面来测。

import * as cheerio from "cheerio";
import { isPartialDate } from "../partial-date.ts";
import { BUILT_IN, FORMAT_KEY, type Format } from "../templates/registry.ts";
import type { Attributes } from "../templates/validation.ts";
import { normalizeKey, subjectIdFromUrl, toLargeCover } from "./douban.ts";
import { sanitizeAttributes } from "./sanitize.ts";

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
  // “其他版本”里链到的条目（页面上只列出几个），和这张专辑在豆瓣的编号（/albums/<编号>/）。没人关联过时是 null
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

// ---------- 日期 ----------

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
// 全角的点、横线也当分隔符
const DATE_MARKS: Record<string, string> = { "．": ".", "－": "-", "—": "-", "–": "-" };
const pad = (value: number) => String(value).padStart(2, "0");

/**
 * 页面上的日期有好几种写法，整理成规范的 2019、2019-10、2019-10-05（见 src/lib/partial-date.ts）：
 * 2001-09-14、2008/10、2005年9月24日、2005年9月、1999年、20061121，英文的 17 October, 2000、June 8, 2004、January 1995，
 * 月、日在前年在后的 10 / 2004、19 / 03 / 2001。
 * 月、日写了 0 的（2003-06-00、2005-00）当作没有写；月的位子上写了一个大于 12 的数、日的位子上写着一个月份的（2005-27-09）是把月和日写反了。
 * 月份、日子对不上的（13 月、2 月 30 日）和认不出的写法都返回 null。
 */
export function normalizeDate(text: string | null | undefined): string | null {
  // 连着的横线当一个（2011--05-02），末尾多出来的点、斜杠去掉（2008.12.01.）
  const source = squash(text ?? "")
    .replace(/[．－—–]/g, (mark) => DATE_MARKS[mark])
    .replace(/-+/g, "-")
    .replace(/[./]+$/, "");
  const month = (name: string) => MONTHS[name.toLowerCase().replace(/\.$/, "")] ?? Number.NaN;
  let match: RegExpExecArray | null;
  // 年一定有；月、日没有时是 undefined，英文的月份不认识时是 NaN
  let parts: [number, number | undefined, number | undefined] | null = null;
  // 分隔符是横线、斜杠、点或者空格，两边可以再带着空格（2004 / 07 / 23）
  if (
    (match = /^(\d{4})(?:((?:\s*[-/.]\s*|\s+)\d{1,2})(?:((?:\s*[-/.]\s*|\s+)\d{1,2}))?|年(\d{1,2})?(?:月(\d{1,2})?日?)?)?$/.exec(
      source,
    ))
  ) {
    // 月、日前面带着分隔符（-03、/10、.5），只留数字
    const digits = (text: string | undefined) =>
      text === undefined ? undefined : Number(text.replace(/\D/g, ""));
    parts = [Number(match[1]), digits(match[2] ?? match[4]), digits(match[3] ?? match[5])];
  } else if ((match = /^(\d{4})(\d{2})(\d{2})$/.exec(source)) || (match = /^(\d{4})(\d{2})$/.exec(source))) {
    parts = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{1,2})\s+([A-Za-z]+\.?),?\s+(\d{4})$/.exec(source))) {
    parts = [Number(match[3]), month(match[2]), Number(match[1])];
  } else if ((match = /^([A-Za-z]+\.?)\s+(\d{1,2}),?\s+(\d{4})$/.exec(source))) {
    parts = [Number(match[3]), month(match[1]), Number(match[2])];
  } else if ((match = /^([A-Za-z]+\.?)\s*(\d{4})$/.exec(source))) {
    parts = [Number(match[2]), month(match[1]), undefined];
  } else if ((match = /^(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(source))) {
    // 月在前、年在后
    parts = [Number(match[2]), Number(match[1]), undefined];
  } else if ((match = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(source))) {
    // 日、月在前、年在后
    parts = [Number(match[3]), Number(match[2]), Number(match[1])];
  }
  if (!parts || Number.isNaN(parts[1]) || Number.isNaN(parts[2])) return null;
  const [year, m, day] = parts;
  const swapped = day !== undefined && m !== undefined && m > 12 && day >= 1 && day <= 12;
  const value =
    day !== undefined && m !== undefined && day > 0
      ? `${year}-${pad(swapped ? day : m)}-${pad(swapped ? m : day)}`
      : m !== undefined && m > 0
        ? `${year}-${pad(m)}`
        : `${year}`;
  return isPartialDate(value) ? value : null;
}

const looksLikeDate = (text: string | undefined) => normalizeDate(text) !== null;

// ---------- 说明和流派 ----------

// 豆瓣的流派有数的这一些。最后一段里有这些词的才是流派（“国语电影原声”不算，那是说明）
const GENRE_WORDS =
  /流行|摇滚|民谣|電子|电子|R&B|爵士|古典|轻音乐|說唱|说唱|世界音乐|布鲁斯|雷鬼|拉丁|音乐剧|放克|灵歌|\bFunk\b|\bSoul\b|\bRock\b|\bJazz\b|\bPop\b|\bClassical\b|\bMetal\b|\bPunk\b|\bCountry\b|\bBlues\b|\bReggae\b|\bLatin\b|\bHip.?Hop\b|\bAlternative\b|\bFolk\b|\bElectronic\b/i;

// 专辑类型、介质，以及版本、地区、语言的说明。最后一段是这些的时候，这一行没有写流派
const DESCRIPTOR_KIND: readonly RegExp[] = [
  /专辑|專輯|单曲|單曲|选集|選集|合辑|合輯|精选|精選|合集|现场|現場|演唱[会會]|录音|小样|翻唱|原声|原聲|配乐|soundtrack|\bost\b|\bo\.s\.t\b|\blive\b|\balbums?\b|\bsingles?\b|\bep\b|\bmaxi\b|\bcompilation\b|\bdemo\b|\bmixtape\b|\bstudio\b|remaster|cast recording|\bdebut\b|\bperformer\b|\bbootleg\b/i,
  /\bcd\b|\bcd-?r\b|\bdvd\d*\b|\bbd\b|\d+\s*cd\b|\d+\s*dvd\b|blu-?ray|黑胶|黑膠|蓝胶|磁带|磁帶|卡带|数字|數字|digital|\bvinyl\b|\blp\b|\brecord\b|cassette|\bsacd\b|\bdsd\b|\bvcd\b|\bavcd\b|\busb\b|\bhdd\b|\bmpg\b|\bmp3\b|光碟|唱片|ＣＤ|ＤＶＤ|シングル|xrcd|\bepcd\b|dualdisc/i,
  /\bimport\b|enhanced|explicit|limited|special|deluxe|edition|extra tracks|original recording|reissue|digipak|copy.?protect|^from \w+|版$|通常盤|初回|限定|预售|非卖品|首版|再版|独立发行|獨立發行|配信限定|贴纸|貼紙|海报|海報|poster|sticker|\bstereo\b|\bmono\b|国语|粤语|台语|英语|日语|法语|德语|韩语|不详|注释|\bprom\b|\btaiwan\b|\bchina\b|\bjapan\b|\beurope\b|\bver\./i,
];

/** 这一段是不是一个说明（专辑类型、介质、版本），而不是流派。 */
const isDescriptor = (text: string) => DESCRIPTOR_KIND.some((pattern) => pattern.test(text));

/**
 * 榜单那一行的最后一段是流派，可这一行没写流派时它其实是一个说明（“… / 专辑 / CD”里的 CD）。
 * 说明挪回说明里，流派记成没有。认识的流派、和什么都看不出来的文字，照旧当流派。
 */
export function sortGenre(
  descriptors: readonly string[],
  genre: string | null,
): { descriptors: string[]; genre: string | null } {
  if (genre === null || GENRE_WORDS.test(genre) || genre === "原声" || genre === "原声配乐" || !isDescriptor(genre))
    return { descriptors: [...descriptors], genre };
  return { descriptors: [...descriptors, genre], genre: null };
}

/** 数一数这段文字里括号开着几个：左括号加一、右括号减一。 */
function openBrackets(text: string): number {
  let depth = 0;
  for (const char of text) {
    if (char === "(" || char === "（") depth++;
    else if (char === ")" || char === "）") depth--;
  }
  return depth;
}

/**
 * 按分隔符把一行切开，每段前后的空白去掉，空段不要。
 * 分隔符是前后带着空格的斜杠：名字自己带的斜杠两边没有空格（AC/DC、放克/灵歌），不算分隔符；
 * 括号里的也不算：几位表演者写在括号里时也是拿斜杠隔开的（“福祿壽（周俊偉 / 金木義則 / 范晓萱） / 2003 / 专辑”）。
 */
function splitLine(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === "(" || char === "（") depth++;
    else if (char === ")" || char === "）") depth = Math.max(0, depth - 1);
    const spaced = (text: string | undefined) => text !== undefined && /\s/.test(text);
    if (depth === 0 && char === "/" && (spaced(line[index - 1]) || spaced(line[index + 1]))) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map(squash).filter(Boolean);
}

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
function readParts(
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

// 只有条目页上才有的几项，再导入时旧资料里有、这次没读到的要留着（见 toMusicRelease 的 mergeRaw）
const SUBJECT_KEYS = [
  "label",
  "barcode",
  "discs",
  "isrc",
  "otherVersions",
  "albumId",
  "tracks",
  "summary",
  "page",
] as const;

// 旧资料里存着的标签和名次
const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const numberOf = (value: unknown): number | null => (typeof value === "number" ? value : null);

// ---------- 版本层 ----------

const anyOf = (descriptors: readonly string[], pattern: RegExp) =>
  descriptors.some((text) => pattern.test(text));

// 几寸的唱片：7"、12 inch、7寸
const inches = (size: number) => new RegExp(`(^|[^\\d])${size}\\s*(?:"|″|inch|寸|吋)`, "i");
const EP = /\bep\b|迷你专辑|mini.?album/i;

// 说明里写着哪种介质。有先后：少见的在前头，免得被常见的盖过去（黑胶的 EP 也是一张黑胶）
const MEDIA: readonly (readonly [RegExp, string])[] = [
  [/\bsacd\b|super audio/i, "sacd"],
  [/黑胶|黑膠|蓝胶|\bvinyl\b|\blp\b|\brecord\b|vinyle/i, "lp"],
  [/磁带|磁帶|卡带|cassette/i, "cassette"],
  [EP, "ep"],
  [/\bcd\b|\bcd-?r\b|\d\s*cd\b|音乐cd|音樂光碟片|音乐光碟|ＣＤ/i, "cd"],
  [/数字|數字|\bdigital\b|\bmpg\b|\bmp3\b/i, "digital"],
];

// 说明里写着实体介质的几种写法。模板的媒体格式里没有的介质（DVD、VCD、USB）也算实体，只是媒体格式留空
const PHYSICAL: readonly RegExp[] = [
  /\bsacd\b|super audio/i,
  /黑胶|黑膠|蓝胶|\bvinyl\b|\blp\b|\brecord\b|vinyle/i,
  /磁带|磁帶|卡带|cassette/i,
  /\bcd\b|\bcd-?r\b|\d\s*cd\b|blu-?ray|\bdvd\d*\b|\bvcd\b|\busb\b|音乐cd|音樂光碟片|音乐光碟|ＣＤ|ＤＶＤ|光碟/i,
];
const DIGITAL = /数字|數字|\bdigital\b|\bmpg\b|\bmp3\b/i;

/** 说明里的介质：写了实体介质没有、写了数字没有、对得上模板里哪一种媒体格式。 */
function mediaOf(descriptors: readonly string[]) {
  const has = (pattern: RegExp) => anyOf(descriptors, pattern);
  return {
    has,
    physical: PHYSICAL.some(has),
    digital: has(DIGITAL),
    medium: MEDIA.find(([pattern]) => has(pattern))?.[1],
  };
}

/**
 * 说明里的介质换成模板里媒体格式的取值（见 BUILT_IN.music 的 mediaFormat）。对不上的介质不写。
 * 7 寸的是单曲；12 寸的写着单曲的才是单曲，别的是 LP（两种一样大，分不出来）。
 * 只写了数字的（哪怕是 EP）是数字发行，记数字：形态那一项是数字。什么介质都没写、只写了是 EP 的记 EP。
 */
export function musicMediaFormat(descriptors: readonly string[]): string | undefined {
  const { has, physical, digital, medium } = mediaOf(descriptors);
  if (has(inches(7)) && (medium === "lp" || has(/\bsingles?\b|单曲|單曲/i))) return "single7";
  if (has(inches(12)) && has(/\bsingles?\b|单曲|單曲/i)) return "single12";
  if (digital && !physical) return "digital";
  return medium ?? (has(EP) ? "ep" : undefined);
}

/**
 * 这张唱片是实体的还是数字的：说明里写了实体介质（CD、黑胶、磁带，还有 DVD 这些模板里没有的）就是实体，只写了数字就是数字，
 * 什么都没写就不替它选，留给录入的人。
 */
export function musicFormat(descriptors: readonly string[]): Format | undefined {
  const { physical, digital } = mediaOf(descriptors);
  if (physical) return "physical";
  return digital ? "digital" : undefined;
}

/** 一张唱片映射成唱片类别的版本层：形态、媒体格式、发行日期、厂牌、条形码。发行日期写成规范的写法（见 normalizeDate）。 */
export function toMusicEdition(
  music: Pick<DoubanMusic, "descriptors" | "releaseDate" | "label" | "barcode">,
): Attributes {
  return sanitizeAttributes(
    {
      [FORMAT_KEY]: musicFormat(music.descriptors),
      mediaFormat: musicMediaFormat(music.descriptors),
      releaseDate: normalizeDate(music.releaseDate) ?? undefined,
      // 只有条目页上才有
      label: music.label ?? undefined,
      barcode: music.barcode ?? undefined,
    },
    BUILT_IN.music,
    "edition",
  );
}

/** 一张唱片要写进目录的资料：版本层的字段，和记着页面上一切资料的原始资料。榜单页上读到的和条目页上读到的都行。 */
export interface MusicRelease {
  // 版本层：形态、媒体格式、发行日期、厂牌、条形码
  attributes: Attributes;
  // 表单字段放不下的资料，比如豆瓣的名次、评分、曲目和简介
  raw: Record<string, unknown>;
  // 之前导过、这次只读到榜单的某一边时（比如重跑了 Top 250、没带流派）怎么合：流派标签累加，这次没有名次就留原来的；
  // 旧资料里从条目页上读到的、这次没读到的也留着
  mergeRaw: (previous: Record<string, unknown>) => Record<string, unknown>;
}

/** 一张唱片（一个豆瓣条目）映射成要写进目录的资料。它归到哪张专辑的作品下，见 music-albums.ts。 */
export function toMusicRelease(music: DoubanMusic): MusicRelease {
  // 又名和标题只是写法上有一点不一样的（多了个空格、换了个标点），不算另一个名字
  const originalTitle =
    music.originalTitle && normalizeKey(music.originalTitle) !== normalizeKey(music.title)
      ? music.originalTitle
      : null;
  const raw = {
    title: music.title,
    originalTitle,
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
    // 以下只有条目页上才有。榜单页上是 undefined，存不进数据库，比的时候也不算
    label: music.label,
    barcode: music.barcode,
    discs: music.discs,
    isrc: music.isrc,
    otherVersions: music.otherVersions,
    albumId: music.albumId,
    tracks: music.tracks,
    summary: music.summary,
    // 读过条目页的记上一笔：认得出哪些还没读过（catalog:music --subjects 接着做），
    // 重算时也不再把页面上明写的几项按榜单那一行的规矩重新拆（见 musicFromRaw）
    page: music.fromSubject ? "subject" : undefined,
  };
  return {
    attributes: toMusicEdition(music),
    raw,
    mergeRaw: (previous) => {
      const read = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined));
      const kept = Object.fromEntries(
        SUBJECT_KEYS.filter((key) => previous[key] !== undefined).map((key) => [key, previous[key]]),
      );
      return {
        ...kept,
        ...read,
        tags: [...new Set([...stringsOf(previous.tags), ...music.tags])],
        rank: music.rank ?? numberOf(previous.rank),
      };
    },
  };
}

const textOf = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;
// 资料里没有这一项时是 undefined（存进数据库时键就没了），有的话按 textOf
const optionalText = (value: unknown): string | null | undefined =>
  value === undefined ? undefined : textOf(value);

// 资料里没有这一项时是 undefined，有的话照它本来的样子
const optionalStrings = (value: unknown): string[] | undefined =>
  value === undefined ? undefined : stringsOf(value);
const optionalNumber = (value: unknown): number | null | undefined =>
  value === undefined ? undefined : numberOf(value);

/**
 * 目录里存着的资料（toMusicRelease 的 raw）还原成一张唱片，按现在的规则重新套一遍时用（见 src/lib/catalog/rebuild.ts）。
 * 读过条目页的（page 是 subject）：每一项都是页面上明写的，照原样还原。
 * 从榜单页导进来的：当初从榜单那一行分出来的歌手、日期、流派和说明，按现在的规矩重新认一遍（见 readParts）。
 * 资料里没有唱片名的（很早以前导进来的）返回 null，这样的没法重算。
 */
export function musicFromRaw(subjectId: string, raw: Record<string, unknown>): DoubanMusic | null {
  const title = textOf(raw.title);
  if (!title) return null;
  const read = {
    subjectId,
    title,
    originalTitle: textOf(raw.originalTitle),
    coverUrl: textOf(raw.coverUrl),
    rating: numberOf(raw.rating),
    votes: numberOf(raw.votes),
    rank: numberOf(raw.rank),
    tags: stringsOf(raw.tags),
    // 榜单页上读到的没有这几项，存进数据库时键就没了；条目页上读到、页面上没写的才是 null。照原来的样子留着
    label: optionalText(raw.label),
    barcode: optionalText(raw.barcode),
    discs: optionalNumber(raw.discs),
    isrc: optionalText(raw.isrc),
    otherVersions: optionalStrings(raw.otherVersions),
    albumId: optionalText(raw.albumId),
    tracks: optionalStrings(raw.tracks),
    summary: optionalText(raw.summary),
  };
  if (raw.page === "subject") {
    return {
      ...read,
      artist: textOf(raw.artist),
      releaseDate: textOf(raw.releaseDate),
      descriptors: stringsOf(raw.descriptors),
      genre: textOf(raw.genre),
      fromSubject: true,
    };
  }
  return {
    ...read,
    ...readParts(textOf(raw.artist) ?? undefined, stringsOf(raw.descriptors), {
      releaseDate: textOf(raw.releaseDate),
      genre: textOf(raw.genre),
    }),
  };
}
