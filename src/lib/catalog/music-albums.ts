// 一张专辑（作品）和它的版本（豆瓣的条目）怎么归到一起。只看资料、不连数据库：
// 导入时按它找一个条目该归到哪个作品下（见 store/music.ts 的 importMusic），重算时按它把整个目录重新归一遍（见 music-album-plan.ts 的 planAlbums）。
//
//   豆瓣给了专辑编号（条目页上“其他版本”里的“全部”链到的 /albums/<编号>/）：一样是同一张专辑，不一样就不是。
//   豆瓣没有编号的（没人建专辑页，或者还没读过条目页）按规矩：标题一样、表演者是同一个人的算同一张（表演者的写法可以不一样，
//   见 title-keys.ts 的 samePerson），专辑类型都写了的要一样。
//
// 条目页上“其他版本”列出的条目不拿来当依据：那一行只列几个，同一张专辑的版本多了就列不全。
// 核对过库里 105 对同编号的条目，有 23 对并没有互相列着。

import type { Attributes } from "../templates/validation.ts";
import { normalizeKey, samePerson } from "../works/title-keys.ts";
import { hasHan, type WorkNames } from "../works/names.ts";
import { sanitizeAttributes } from "./sanitize.ts";
import { normalizeDate } from "../core/partial-date.ts";
import { BUILT_IN } from "../templates/built-in.ts";
import { splitLine } from "./douban/music-genre.ts";

/** 一个版本（豆瓣的一个条目）归专辑时用得着的几项，都从它存着的原始资料里来。 */

export interface ReleaseInfo {
  subjectId: string;
  title: string;
  // 豆瓣给的另一个名字：条目页上的“又名”，或者榜单页上标题后面小一号的那个名字。没有时是 null。照页面上写的记，没挑过
  originalTitle: string | null;
  artist: string | null;
  // 专辑类型和介质，见 douban/music-release.ts
  descriptors: string[];
  // 流派，页面上没写时是 null
  genre: string | null;
  // 发行日期（整理成规范的写法以后）那一年，日期认不出时是 null
  releaseYear: number | null;
  // 豆瓣的专辑编号。页面上没有“其他版本”、或者还没读过条目页时是 null
  albumId: string | null;
  votes: number | null;
}

const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const numberOf = (value: unknown): number | null => (typeof value === "number" ? value : null);
const textOf = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

/** 发行日期那一年的四位数字。页面上的写法有好几种（见 src/lib/core/partial-date.ts 的 normalizeDate），认不出的当作没有。 */
const yearOf = (text: string | null): number | null => {
  const date = normalizeDate(text);
  return date === null ? null : Number(date.slice(0, 4));
};

/** 从一个条目存着的原始资料（toMusicRelease 的 raw）里取出归专辑用得着的几项。 */
export function releaseInfo(subjectId: string, raw: Record<string, unknown>): ReleaseInfo {
  return {
    subjectId,
    title: textOf(raw.title) ?? "",
    originalTitle: textOf(raw.originalTitle),
    artist: textOf(raw.artist),
    descriptors: stringsOf(raw.descriptors),
    genre: textOf(raw.genre),
    releaseYear: yearOf(textOf(raw.releaseDate)),
    albumId: textOf(raw.albumId),
    votes: numberOf(raw.votes),
  };
}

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

/** 标题、表演者、专辑类型是不是同一张专辑。没有表演者的不算：合辑、原声带常常没有表演者，没法确认是同一张。 */
export function sameByRule(a: ReleaseInfo, b: ReleaseInfo): boolean {
  // 没有标题的（很早以前导进来的）也没法比
  if (!a.artist || !b.artist || normalizeKey(a.title) === "") return false;
  if (normalizeKey(a.title) !== normalizeKey(b.title)) return false;
  // 表演者的写法可以不一样：只有英文名的和英文名中文名都写的、后面多带了乐团名的，都是同一个人（见 samePerson）
  if (!samePerson(a.artist, b.artist)) return false;
  const type = albumType(a.descriptors);
  const other = albumType(b.descriptors);
  return type === null || other === null || type === other;
}

/**
 * 两个条目是不是同一张专辑的版本。
 * 豆瓣给了编号就只认编号：一样是，不一样不是。王菲有两张都叫《王菲》的专辑，标题、表演者、类型都一样，靠编号才分得开。
 * 没有编号（至少一边没有）时按规矩：标题、表演者只差写法的，专辑类型都写了的要一样。
 */
export function sameAlbum(a: ReleaseInfo, b: ReleaseInfo): boolean {
  if (a.albumId && b.albumId) return a.albumId === b.albumId;
  return sameByRule(a, b);
}

/**
 * 一个条目归不归得到这个作品下：作品名下的版本里有一个和它是同一张专辑就归（见 sameAlbum）。
 * 作品名下的版本有专辑编号时只认编号：编号不一样就是另一张专辑，标题、表演者一样也不归过去。
 */
export function joinsAlbum(release: ReleaseInfo, siblings: readonly ReleaseInfo[]): boolean {
  const albumIds = new Set(siblings.map((sibling) => sibling.albumId).filter(Boolean));
  if (release.albumId && albumIds.size > 0) return albumIds.has(release.albumId);
  return siblings.some((sibling) => sameByRule(release, sibling));
}

/** 一张专辑作为作品存着的资料：加上按名下版本的标题、条目页上的又名算出来的别名（见 albumNames）。 */
export interface AlbumWork extends WorkNames {
  title: string;
  attributes: Attributes;
  popularity: number | null;
  albumId: string | null;
}

// 评价人数多的在前，一样多时条目编号小的在前
export const byVotes = <T extends ReleaseInfo>(a: T, b: T) =>
  (b.votes ?? 0) - (a.votes ?? 0) || a.subjectId.localeCompare(b.subjectId);
export const leadOf = <T extends ReleaseInfo>(releases: readonly T[]): T => [...releases].sort(byVotes)[0];

// 几个版本里按评价人数排，头一个有这一项的取它
const firstOf = <T>(releases: readonly ReleaseInfo[], pick: (release: ReleaseInfo) => T | null): T | null =>
  [...releases].sort(byVotes).flatMap((release) => pick(release) ?? [])[0] ?? null;

/**
 * 一张专辑的作品资料，按它的版本算：标题、艺术家、专辑类型和流派跟着评价人数最多的那个版本
 * （排头那个版本没写的，用别的版本里的），首发年份取几个版本里最早的，热度取几个里最大的，
 * 专辑编号是版本里有的那一个（同一个作品下的版本编号应该一样，见 planAlbums），别名见 albumNames。
 */
export function albumWorkOf(releases: readonly ReleaseInfo[]): AlbumWork {
  const lead = leadOf(releases);
  const most = Math.max(...releases.map((release) => release.votes ?? 0));
  const years = releases.flatMap((release) => (release.releaseYear === null ? [] : [release.releaseYear]));
  return {
    title: lead.title,
    attributes: sanitizeAttributes(
      {
        artist: lead.artist,
        albumType: firstOf(releases, (release) => albumType(release.descriptors)),
        firstReleaseYear: years.length > 0 ? Math.min(...years) : null,
        genre: firstOf(releases, (release) => release.genre),
      },
      BUILT_IN.music,
      "work",
    ),
    popularity: most > 0 ? most : null,
    albumId: releases.find((release) => release.albumId)?.albumId ?? null,
    ...albumNames(releases, lead.title),
  };
}

/**
 * 一个版本自己的名字，记在版本层的“版本名”上：条目的标题和它归的那个作品的标题不一样时，就是条目的标题
 * （《范特西 (再版)》归在《范特西》下）。只差写法的（简繁体、多了个空格）不算不一样，没有版本名。
 * 归到一张专辑下的几个条目靠它分得开。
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

/**
 * 一张专辑的别名。同游戏一样：原始的名字就是作品的标题（排头那个版本的，是调用的人给的 title），别的名字都是别名；
 * 唱片不挑中文名、不分中文名还是外文名（中文名一直是空的）。规矩三条：
 *
 *   1. 名下每个版本条目页上的“又名”都是作品的别名。豆瓣记在又名里的就是别名，有几个是几个，一条一条照抄，不挑也不改写
 *      （《How To Train Your Dragon》又名“驯龙记 电影原声”；《Westlife》又名“Westlife (American Edition)”；
 *      “孙燕姿同名专辑”这种说法也照原样记；同标题一模一样的、只差写法的也记：豆瓣上就有人把名字又写进了又名）。
 *   2. 别的版本自己的名字，写着和作品的名字不同的文字的（一个中文、一个外文），也是作品的别名：同一张专辑在另一种文字里
 *      就是叫这个名字（《La La Land (Original Motion Picture Soundtrack)》和《爱乐之城：电影原声带》）。只是写法不一样的
 *      （简繁体、多了个“精装版”）是版本自己的标题，不算作品的名字；在标题后面加了一段、或者只是标题里的一截的
 *      （H³M 和 H³M(加強版)）也一样不算。
 *   3. 同一个名字只记一次，写法以豆瓣的又名为准（一个版本的又名写“陶喆同名专辑”，另一个版本自己的名字写“陶喆:同名专辑”，
 *      记前者）。
 *
 * 两个版本互为对方的别名时（中文版的又名是英文名，英文版的又名是中文名：《范特西》又名 Fantasy，《Fantasy》又名 范特西），
 * 不管哪个版本排头，另一种文字的名字都靠第 1 条进了别名；第 2 条只是补上又名里没写着的。
 * 又名的几个名字怎么分开见 akaNames；全是符号的（★、†、++）也是别名。
 * 别名的先后：别的版本自己的名字在前（多半是这张专辑在另一种文字里通行的名字），各版本的又名在后，评价人数多的版本在前。
 */
export function albumNames(releases: readonly ReleaseInfo[], title: string): WorkNames {
  const titled = hasHan(title);
  const titleKey = normalizeKey(title);
  // 同一个名字只记一次：认的是不分大小写、标点、空白的“长相”，记下来的是写法。先记的排在前头，后来的是同一个名字时只换写法
  const spellings = new Map<string, string>();
  for (const release of [...releases].sort(byVotes)) {
    const key = normalizeKey(release.title);
    if (hasHan(release.title) === titled || key === titleKey || spellings.has(key)) continue;
    if (key.includes(titleKey) || titleKey.includes(key)) continue;
    spellings.set(key, release.title);
  }
  const taken = new Set<string>();
  for (const release of [...releases].sort(byVotes)) {
    for (const name of akaNames(release)) {
      // 全是符号的名字去掉符号什么都不剩，拿它本身认，不然会被当成没有名字
      const identity = normalizeKey(name) || name;
      if (taken.has(identity)) continue;
      taken.add(identity);
      // 新名字添在后头；别的版本的名字先记下的，写法换成又名上的
      spellings.set(identity, name);
    }
  }
  return { chineseName: null, aliases: [...spellings.values()] };
}

/**
 * 一个条目上“又名”里的几个名字：拿斜杠隔着的分开算（见 douban/music-genre.ts 的 splitLine）。
 * 整个又名连着出现在这个条目的标题里的不切：那是一个自己带着斜杠的名字
 * （《Fate / stay night EDテーマソング「あなたがいた森」》又名“Fate / stay night ED”）。豆瓣上拿斜杠隔开写几个名字的，不会整个写在标题里。
 */
function akaNames(release: ReleaseInfo): string[] {
  if (!release.originalTitle) return [];
  if (release.title.includes(release.originalTitle)) return [release.originalTitle];
  return splitLine(release.originalTitle);
}
