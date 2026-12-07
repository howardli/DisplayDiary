// 把一条豆瓣唱片的条目整理成要写进公共目录的资料：说明里的介质和形态换成模板的字段（toMusicEdition），
// 连同页面上读到的一切（toMusicRelease）；再把存下来的资料还原成一条条目（musicFromRaw，重算时用）。
import { normalizeDate } from "../../core/partial-date.ts";
import { squash } from "../../core/text.ts";
import { BUILT_IN } from "../../templates/built-in.ts";
import { FORMAT_KEY, type Format } from "../../templates/definition.ts";
import type { Attributes } from "../../templates/validation.ts";
import { sanitizeAttributes } from "../sanitize.ts";
import { readParts, type DoubanMusic } from "./music.ts";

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

// 说明里写着哪种介质。有先后：少见的在前头，免得被常见的盖过去（黑胶的 EP 也是一张黑胶）
const MEDIA: readonly (readonly [RegExp, string])[] = [
  [/\bsacd\b|super audio/i, "sacd"],
  [/黑胶|黑膠|蓝胶|\bvinyl\b|\blp\b|\brecord\b|vinyle/i, "lp"],
  [/磁带|磁帶|卡带|cassette/i, "cassette"],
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
 * 只写了数字的（哪怕是 EP）是数字发行，记数字：形态那一项是数字。
 * EP 是专辑的类型，不是介质：CD 上的 EP 记 CD，什么介质都没写、只写了是 EP 的媒体格式留空
 * （是 EP 这件事记在作品层的专辑类型上，见 music-albums.ts 的 albumType）。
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
  // 又名照页面上写的记，同标题只差写法的、一模一样的也记：豆瓣把它写在又名里，它就是别名（见 music-albums.ts 的 albumNames）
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
