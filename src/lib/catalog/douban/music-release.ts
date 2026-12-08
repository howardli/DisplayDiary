// 把一条豆瓣唱片的条目整理成要写进公共目录的资料：作品（toMusicWork）、说明里的介质和形态换成模板的字段（toMusicEdition），
// 连同页面上读到的一切（toMusicRelease）；再把存下来的资料还原成一条条目（musicFromRaw，重算时用）。
// 一个条目就是一个作品、一个版本：目录里的唱片不归并，同一张专辑的几个条目就是几个作品（见 store/subjects.ts）。
import { normalizeDate } from "../../core/partial-date.ts";
import { squash } from "../../core/text.ts";
import { BUILT_IN } from "../../templates/built-in.ts";
import { FORMAT_KEY, type Format } from "../../templates/definition.ts";
import type { Attributes } from "../../templates/validation.ts";
import type { WorkNames } from "../../works/names.ts";
import { normalizeKey } from "../../works/title-keys.ts";
import { sanitizeAttributes } from "../sanitize.ts";
import { numberOf, stringsOf, textOf } from "../raw.ts";
import { readParts, type DoubanMusic } from "./music.ts";
import { splitLine } from "./music-genre.ts";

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

// ---------- 版本层 ----------

const anyOf = (descriptors: readonly string[], pattern: RegExp) =>
  descriptors.some((text) => pattern.test(text));

// 几寸的唱片：7"、12 inch、7寸
const inches = (size: number) => new RegExp(`(^|[^\\d])${size}\\s*(?:"|″|inch|寸|吋)`, "i");

// 几种介质在说明里的写法
const SACD = /\bsacd\b|super audio/i;
const VINYL = /黑胶|黑膠|蓝胶|\bvinyl\b|\blp\b|\brecord\b|vinyle/i;
const CASSETTE = /磁带|磁帶|卡带|cassette/i;
const CD = /\bcd\b|\bcd-?r\b|\d\s*cd\b|音乐cd|音樂光碟片|音乐光碟|ＣＤ/i;
const DIGITAL = /数字|數字|\bdigital\b|\bmpg\b|\bmp3\b/i;
// 模板的媒体格式里没有的介质（蓝光、DVD、VCD、USB）：只用来判断是不是实体，媒体格式留空
const OTHER_DISCS = /blu-?ray|\bdvd\d*\b|\bvcd\b|\busb\b|ＤＶＤ|光碟/i;

// 说明里写着哪种介质。有先后：少见的在前头，免得被常见的盖过去（黑胶的 EP 也是一张黑胶）
const MEDIA: readonly (readonly [RegExp, string])[] = [
  [SACD, "sacd"],
  [VINYL, "lp"],
  [CASSETTE, "cassette"],
  [CD, "cd"],
  [DIGITAL, "digital"],
];

// 说明里写着实体介质的几种写法：模板的媒体格式里有的那四种，加上 OTHER_DISCS 这些没有的
const PHYSICAL: readonly RegExp[] = [SACD, VINYL, CASSETTE, CD, OTHER_DISCS];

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
 * 只写了数字的（哪怕是 EP）是数字发行，记数字：形态那一项是数字。
 * EP 是专辑的类型，不是介质：CD 上的 EP 记 CD，什么介质都没写、只写了是 EP 的媒体格式留空
 * （是 EP 这件事记在作品层的专辑类型上，见下面的 albumType）。
 */
export function musicMediaFormat(descriptors: readonly string[]): string | undefined {
  const { has, physical, digital, medium } = mediaOf(descriptors);
  if (has(inches(7)) && (medium === "lp" || has(/\bsingles?\b|单曲|單曲/i))) return "single7";
  if (has(inches(12)) && has(/\bsingles?\b|单曲|單曲/i)) return "single12";
  if (digital && !physical) return "digital";
  return medium ?? undefined;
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

// ---------- 作品层 ----------

// 专辑类型的几种写法，归成这几类。少见的在前头，免得被常见的盖过去（“原声专辑”是原声，“精选专辑”是选集）
const ALBUM_TYPES: readonly (readonly [RegExp, string])[] = [
  [/原声|原聲|配乐|配樂|soundtrack|^o\.?s\.?t\.?$/i, "soundtrack"],
  [/现场|現場|演唱[会會]|\blive\b/i, "live"],
  [/选集|選集|精选|精選|合辑|合輯|合集|compilation/i, "compilation"],
  [/单曲|單曲|\bsingle|maxi/i, "single"],
  [/\bep\b|epcd/i, "ep"],
  [/专辑|專輯|\balbums?\b/i, "album"],
  [/翻唱|\bcover\b/i, "cover"],
  [/小样|\bdemo\b/i, "demo"],
];

/** 说明里的专辑类型（专辑、EP、单曲、现场、选集、原声……），说明的第一项是类型的算数。看不出来时是 null。 */
export function albumType(descriptors: readonly string[]): string | null {
  for (const descriptor of descriptors) {
    for (const [pattern, type] of ALBUM_TYPES) {
      if (pattern.test(descriptor)) return type;
    }
  }
  return null;
}

/** 发行日期那一年的四位数字。页面上的写法有好几种（见 src/lib/core/partial-date.ts 的 normalizeDate），认不出的当作没有。 */
const yearOf = (text: string | null): number | null => {
  const date = normalizeDate(text);
  return date === null ? null : Number(date.slice(0, 4));
};

/**
 * “又名”里的几个名字：拿斜杠隔着的分开算（见 music-genre.ts 的 splitLine）。
 * 整个又名连着出现在标题里的不切：那是一个自己带着斜杠的名字
 * （《Fate / stay night EDテーマソング「あなたがいた森」》又名“Fate / stay night ED”）。豆瓣上拿斜杠隔开写几个名字的，不会整个写在标题里。
 * 同一个名字只记一次：认的是不分大小写、标点、空白的“长相”。全是符号的名字（★、†）去掉符号什么都不剩，拿它本身认，不然会被当成没有名字。
 */
function akaNames(title: string, originalTitle: string | null): string[] {
  if (!originalTitle) return [];
  if (title.includes(originalTitle)) return [originalTitle];
  const names: string[] = [];
  const identityOf = (name: string) => normalizeKey(name) || name;
  for (const name of splitLine(originalTitle)) {
    if (!names.some((taken) => identityOf(taken) === identityOf(name))) names.push(name);
  }
  return names;
}

/** 一张唱片作为作品要写进目录的资料：作品就这一个条目，所以都是条目上写的。 */
export interface MusicWork extends WorkNames {
  title: string;
  // 艺术家、专辑类型、首发年份、流派
  attributes: Attributes;
  // 评价人数
  popularity: number | null;
}

/**
 * 一张唱片（一个豆瓣条目）映射成作品：标题、艺术家、专辑类型、首发年份、流派都取条目上写的，热度是评价人数
 * （还没有人评价时是 null，不是 0）。
 * 同游戏一样别的叫法都是别名；不挑中文名、不分中文名还是外文名（中文名一直是空的）。
 * 别名是条目页上的“又名”：豆瓣记在又名里的就是别名，有几个是几个，一条一条照抄，不挑也不改写
 * （《How To Train Your Dragon》又名“驯龙记 电影原声”；“孙燕姿同名专辑”这种说法也照原样记；
 * 和标题一模一样的、只差写法的也照收，豆瓣上就有人把名字又写进了又名），怎么分开见 akaNames。
 */
export function toMusicWork(music: DoubanMusic): MusicWork {
  const votes = music.votes ?? 0;
  return {
    title: music.title,
    attributes: sanitizeAttributes(
      {
        artist: music.artist,
        albumType: albumType(music.descriptors),
        firstReleaseYear: yearOf(music.releaseDate),
        genre: music.genre,
      },
      BUILT_IN.music,
      "work",
    ),
    popularity: votes > 0 ? votes : null,
    chineseName: null,
    aliases: akaNames(music.title, music.originalTitle),
  };
}

// ---------- 版本名 ----------

/**
 * 一个版本自己的名字，记在版本层的“版本名”上：条目的标题和它挂着的那个作品的标题不一样时，就是条目的标题。
 * 只差写法的（简繁体、多了个空格）不算不一样，没有版本名。
 * 目录里的唱片一个条目一个作品，两边一样，没有版本名（以前并到一张专辑下的，迁移 0023 每个只留了评价人数最多的那一条）。
 * 留着它防的是万一：版本挂在一个名下不止一个目录版本的作品下时（见 store/subjects.ts 的 followsSubject），靠它和别的条目分得开。
 */
export function editionNameOf(title: string, workTitle: string): string | undefined {
  const key = normalizeKey(title);
  return key !== "" && key !== normalizeKey(workTitle) ? title : undefined;
}

/**
 * 一个唱片的版本层的资料，加上按作品的标题算出来的“版本名”（见 editionNameOf）。title 是这个条目自己的标题，
 * 不是文字（很早以前导进来的资料里没有）时当作和作品的标题一样。
 */
export function withEditionName(attributes: Attributes, title: unknown, workTitle: string): Attributes {
  const next = { ...attributes };
  const name = typeof title === "string" ? editionNameOf(title, workTitle) : undefined;
  if (name === undefined) delete next.editionName;
  else next.editionName = name;
  return next;
}

// ---------- 一条条目的全部资料 ----------

/** 一张唱片要写进目录的资料：作品，版本层的字段，和记着页面上一切资料的原始资料。榜单页上读到的和条目页上读到的都行。 */
export interface MusicRelease {
  work: MusicWork;
  // 版本层：形态、媒体格式、发行日期、厂牌、条形码
  attributes: Attributes;
  // 表单字段放不下的资料，比如豆瓣的名次、评分、曲目和简介
  raw: Record<string, unknown>;
  // 之前导过、这次只读到榜单的某一边时（比如重跑了 Top 250、没带流派）怎么合：流派标签累加，这次没有名次就留原来的；
  // 旧资料里从条目页上读到的、这次没读到的也留着
  mergeRaw: (previous: Record<string, unknown>) => Record<string, unknown>;
}

/** 一张唱片（一个豆瓣条目）映射成要写进目录的资料：作品、版本层、原始资料。 */
export function toMusicRelease(music: DoubanMusic): MusicRelease {
  // 又名照页面上写的记，同标题只差写法的、一模一样的也记：豆瓣把它写在又名里，它就是别名（见 toMusicWork）
  const originalTitle = music.originalTitle ? squash(music.originalTitle) || null : null;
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
    work: toMusicWork({ ...music, originalTitle }),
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
