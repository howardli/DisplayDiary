// 解析豆瓣电影和音乐的榜单页。音乐 Top 250 和音乐标签页是同一个模板。
// 榜单页上就有标题、封面、年份、导演或歌手、评分和评价人数，所以不用再逐个打开条目页。
// 这里只解析、不发请求，所以可以拿保存下来的页面来测。

import * as cheerio from "cheerio";
import { CATEGORIES } from "../categories/registry.ts";
import { normalizeKey, subjectIdFromUrl, toLargeCover } from "./douban.ts";
import type { DoubanListItem } from "./douban-lists.ts";
import type { CatalogWorkInput } from "./igdb.ts";
import { sanitizeAttributes } from "./sanitize.ts";

/** 豆瓣电影 Top 250 上的一部电影。 */
export interface DoubanMovie {
  subjectId: string;
  title: string;
  // 榜单上中文名后面的那个名字，通常是原名
  originalTitle: string | null;
  director: string | null;
  cast: string | null;
  year: number | null;
  countries: string[];
  genres: string[];
  coverUrl: string | null;
  rating: number | null;
  // 评价人数，当作热度
  votes: number | null;
  // 在榜单上的名次
  rank: number | null;
  // 榜单上的一句话
  quote: string | null;
}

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

/** 一段网页源码里的文字。 */
const textOf = (html: string) => squash(cheerio.load(`<body>${html}</body>`)("body").text());

/** 页面上的数字，空着的时候是 null。 */
function toNumber(text: string): number | null {
  const trimmed = squash(text);
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isNaN(value) ? null : value;
}

const toVotes = (text: string): number | null =>
  toNumber(/(\d+)\s*人评价/.exec(text)?.[1] ?? "");

/** 榜单上的海报是小图，换成大图的地址。别的网站的地址原样返回。 */
export function toLargePoster(url: string | null): string | null {
  return url?.replace(/\/view\/photo\/s_ratio_poster\//, "/view/photo/l_ratio_poster/") ?? null;
}


/** 用斜线隔开的一串名字合成一个字段。以省略号结尾的那一段是榜单上放不下被截断的，不要。 */
function joinNames(text: string | undefined): string | null {
  const kept = (text ?? "")
    .split(/\s*\/\s*/)
    .map((name) => squash(name))
    .filter((name) => name !== "" && !/[.…]{2,}$/.test(name));
  return kept.length > 0 ? kept.join("、") : null;
}

// 繁体字里才有的写法，用来认出跟在中文名后面的原名，比如“无间道 無間道”。简体的书名和片名里不会用到这些字。
const TRADITIONAL_ONLY =
  /[賽萊嶺殺無間樣華學國會風時電車說對這們個愛樂爾寶灣龍義歲護覺賓離難響顧飛馬鳥魚麗嚴萬聲戲劇場誌關隊長實際點為與書畫夜夢還來過熱開門問題變讓給誰從業東頭髮經遠夠專屬豐標確認識謝絕戰爭環靈魂細輝邊蘋藍蘭譜戀縱緣綠網維線語誠誤調談請論諸謀講證譯讀賣贊贏趕跡輕輪轉辦農連週進運達違遙鄉雙雜雞雲靜頁頂項順須頑顯飯飲養館驚體鬥鮮鳳鳴麥麵黃黨齊齒龜於藉隻穩單壓壞壯壺處備僅價億償優儲兌兒內兩冊寫軍擊據擇敵數斷晝術棄樓榮槍樹橋機橫歡歷殘湯溝滅滿漸潛澤濕濟燈營獨獲獸獻現產異當發盡監盤眾礎禍禮種窮竊競筆節範簡籃類糧紀約紅紋納紙級紛紹結絲綁緒緊編縣縮總織繼續罷羅罰習聯聽職臨興舊艦藝藥蘇虛蟲蠻衛衝裝裡製複視覽觀計訓討記許設註評試詩話議負財貢責貨貪貫費貴買貸賀資賜賬賺購贖趙趨躍軌輸辭逕遊遜遞適選遺鄰醫釋鈴銀銘錄錢錯鍋鍵鎮鏡鐘鐵鑒閃閉閑閱闊陝隨隱雖驅驗魯]/;

/**
 * 清单上的片名把中文名和原名连在一起写，比如“肖申克的救赎 The Shawshank Redemption”。
 * 原名有三种样子：外文的（西文、阿拉伯文都算）、带假名的（日文）、繁体的，各认各的；认不出来就整个当片名。
 */
export function splitTitle(text: string): Pick<DoubanMovie, "title" | "originalTitle"> {
  const whole = squash(text);
  // 外文：中文名后面，从第一个“往后一个汉字都没有”的词开始
  const foreign = /^(.*[\u4e00-\u9fff]\S*?)\s+(\S[^\u4e00-\u9fff]*)$/u.exec(whole);
  if (foreign) return { title: foreign[1], originalTitle: foreign[2] };

  // 按空格切开，从少到多试：后半段里有假名或者繁体字的写法，就是原名
  const words = whole.split(" ");
  for (let cut = 1; cut < words.length; cut++) {
    const head = words.slice(0, cut).join(" ");
    const rest = words.slice(cut).join(" ");
    // 原名和中文名一模一样，就只留一个
    if (normalizeKey(rest) === normalizeKey(head)) return { title: head, originalTitle: null };
    if (/[\u3040-\u30ff]/.test(rest) || TRADITIONAL_ONLY.test(rest)) {
      return { title: head, originalTitle: rest };
    }
  }
  return { title: whole, originalTitle: null };
}

// 清单上的类型、国家用斜线隔开，“犯罪 / 剧情”“中国大陆/中国香港”两种写法都有
const splitNames = (text: string | undefined): string[] =>
  (text ?? "")
    .split(/\s*\/\s*/)
    .map(squash)
    .filter(Boolean);

/** 片单上的一条映射成电影。名次和一句话只有 Top 250 的榜单上有，这里没有。 */
export function toMovieFromListItem(item: DoubanListItem): DoubanMovie {
  return {
    subjectId: item.subjectId,
    ...splitTitle(item.title),
    director: joinNames(item.facts["导演"]),
    cast: joinNames(item.facts["主演"]),
    year: toNumber(item.facts["年份"] ?? ""),
    countries: splitNames(item.facts["制片国家/地区"]),
    genres: splitNames(item.facts["类型"]),
    coverUrl: toLargePoster(item.coverUrl),
    rating: item.rating,
    votes: item.votes,
    rank: null,
    quote: null,
  };
}

/** “导演: 甲 / 乙   主演: 丙 / 丁 /...”这样的一行。 */
export function splitCredits(line: string): Pick<DoubanMovie, "director" | "cast"> {
  const director = /导演\s*[:：]\s*(.+)/.exec(line)?.[1];
  const cast = /主演\s*[:：]\s*(.+)/.exec(line)?.[1];
  return {
    director: joinNames(director?.split(/主演\s*[:：]/)[0]),
    cast: joinNames(cast),
  };
}

/** “1994 / 美国 英国 / 剧情 科幻”这样的一行：年份、制片国家、类型。 */
export function splitMovieMeta(line: string): Pick<DoubanMovie, "year" | "countries" | "genres"> {
  const parts = line.split("/").map(squash).filter(Boolean);
  const year = parts[0] ?? "";
  return {
    year: /^\d{4}$/.test(year) ? Number(year) : null,
    countries: parts[1] ? parts[1].split(/\s+/) : [],
    genres: parts.slice(2).join(" ").split(/\s+/).filter(Boolean),
  };
}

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

/** 电影 Top 250 的一页，一页 25 部。被拦截或者页面变了时返回空数组。 */
export function parseMovieListPage(html: string): DoubanMovie[] {
  const $ = cheerio.load(html);
  return $("div.item")
    .map((_, element) => {
      const item = $(element);
      // 中文名和外文名各在一个 span.title 里，外文名前面带着一个斜线
      const titles = item
        .find(".hd span.title")
        .map((__, span) => squash($(span).text()).replace(/^\/\s*/, ""))
        .get();
      // 两行：导演和主演，年份、国家和类型
      const lines = (item.find(".bd p").first().html() ?? "")
        .split(/<br\s*\/?>/i)
        .map(textOf);
      return {
        subjectId: subjectIdFromUrl(item.find(".pic a").first().attr("href")) ?? "",
        title: titles[0] ?? "",
        originalTitle: titles[1] ?? null,
        ...splitCredits(lines[0] ?? ""),
        ...splitMovieMeta(lines[1] ?? ""),
        coverUrl: toLargePoster(item.find(".pic img").first().attr("src") ?? null),
        rating: toNumber(item.find(".rating_num").text()),
        votes: toVotes(
          item
            .find(".bd span")
            .filter((__, span) => /人评价/.test($(span).text()))
            .first()
            .text(),
        ),
        rank: toNumber(item.find(".pic em").text()),
        quote: squash(item.find(".quote").text()) || null,
      };
    })
    .get()
    .filter((movie) => movie.subjectId !== "" && movie.title !== "");
}

/**
 * 音乐 Top 250 或标签页的一页，一页 20 或 25 张。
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

/** 一部电影映射成电影类别的作品。排名、评分这些表单里没有的放在 raw 里。 */
export function toMovieWork(movie: DoubanMovie): CatalogWorkInput {
  const raw = {
    title: movie.title,
    originalTitle: movie.originalTitle,
    director: movie.director,
    cast: movie.cast,
    year: movie.year,
    countries: movie.countries,
    genres: movie.genres,
    rating: movie.rating,
    votes: movie.votes,
    rank: movie.rank,
    quote: movie.quote,
    list: movie.rank ? "https://movie.douban.com/top250" : null,
    subjectUrl: `https://movie.douban.com/subject/${movie.subjectId}/`,
    coverUrl: movie.coverUrl,
  };
  return {
    category: "movie",
    title: movie.title,
    attributes: sanitizeAttributes(
      {
        director: movie.director,
        cast: movie.cast,
        originalTitle: movie.originalTitle,
        releaseYear: movie.year,
        country: movie.countries.join("、"),
        genre: movie.genres.join("、"),
      },
      CATEGORIES.movie,
      "work",
    ),
    popularity: movie.votes,
    // 电影和音乐的条目编号是两套，数字会撞，所以来源分开写
    source: "douban-movie",
    externalId: movie.subjectId,
    coverUrl: movie.coverUrl,
    raw,
    // 之前导过、这次读到的资料里没有名次和一句话时（比如从片单重跑）：留原来的
    mergeRaw: (previous) => ({
      ...raw,
      rank: movie.rank ?? numberOf(previous.rank),
      quote: movie.quote ?? (typeof previous.quote === "string" ? previous.quote : null),
    }),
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
