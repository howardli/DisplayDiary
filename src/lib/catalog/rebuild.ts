// catalog:rebuild 的规则：导入脚本里的解析规则改了以后，按目录里存着的原始资料把公共目录重算一遍。
// 不访问任何网站，只用库里存着的资料，所以不连数据库也能测。读库、写库在 scripts/catalog-rebuild.mts。
//
//   唱片：按当初从豆瓣读到的资料（external_ids.raw）重新算流派和说明，补上版本层的形态、媒体格式、版本名、发行日期、厂牌、条形码
//   书：装帧归到模板里的几种装帧上
//   两样的作品都跟着条目重算（planWork）：标题、基本信息、热度，唱片的别名从“又名”里来。只算作品名下就这一个条目的，
//   目录里一个条目一个作品（见 store/subjects.ts）；以前并到一起的，迁移 0023 每个只留了评价人数最多的那一条。
//   万一还有名下好几个条目的（手工并进去的），不跟着其中一个换，不动
// 游戏不在这儿：它们的资料在 LaunchBox 的数据包里，用 npm run catalog:games -- --refresh 重套。

import { musicFromRaw, toMusicRelease, withEditionName } from "./douban/music-release.ts";
import { normalizeBinding } from "./douban/book.ts";
import { textOf } from "./raw.ts";
import { sameData } from "./store/lookup.ts";
import { sanitizeAttributes } from "./sanitize.ts";
import { BUILT_IN } from "../templates/built-in.ts";

/** 一项资料的前后：“哪个字段：原来的 → 现在的”。字段带着它在哪一层，比如 edition.releaseDate、raw.genre、work.artist。 */
export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

/** 报出来时怎么写一项的值：没有就是“（没有）”，别的照 JSON 的写法。 */
const showValue = (value: unknown): string =>
  value === undefined || value === null ? "（没有）" : JSON.stringify(value);

/** 把一项改动写成一句话。 */
export const describeChange = (change: FieldChange): string =>
  `${change.field}：${showValue(change.before)} → ${showValue(change.after)}`;

/** prefix 是这一层在字段前面的叫法，比如 edition、raw。 */
function changedFields(
  prefix: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): FieldChange[] {
  const keys = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ].filter((key) => !sameData(before[key], after[key]));
  return keys.map((key) => ({
    field: prefix ? `${prefix}.${key}` : key,
    before: before[key],
    after: after[key],
  }));
}

// ---------- 作品 ----------

/** 目录里一个条目的作品现在存着的几项。 */
export interface WorkState {
  workId: string;
  title: string;
  attributes: Record<string, unknown>;
  popularity: number | null;
  chineseName: string | null;
  aliases: string[];
  // 名字是人工核对过的（works.aliases_checked_at 有值）：那是作品自己的资料，不按条目重算
  checked: boolean;
}

/**
 * 作品按条目重算以后的样子。chineseName、aliases 不给的是这一样不记别的叫法（书），作品上原来的不动。
 */
export interface WorkFacts {
  title: string;
  attributes: Record<string, unknown>;
  popularity?: number | null;
  chineseName?: string | null;
  aliases?: string[];
}

/** 一个作品重算以后要改的。set 里只有变了的那几项。 */
export interface WorkPlan {
  workId: string;
  changes: FieldChange[];
  set: {
    title?: string;
    attributes?: Record<string, unknown>;
    popularity?: number | null;
    chineseName?: string | null;
    aliases?: string[];
  };
}

/**
 * 作品按条目重算，和现在存着的比，算出要改什么。什么都不用改时返回 null。
 * 别的叫法只在没有人工核对过时才换（见 catalog:aliases）。
 */
export function planWork(state: WorkState, next: WorkFacts): WorkPlan | null {
  const changes: FieldChange[] = [];
  const set: WorkPlan["set"] = {};
  if (state.title !== next.title) {
    changes.push({ field: "title", before: state.title, after: next.title });
    set.title = next.title;
  }
  const facts = changedFields("", state.attributes, next.attributes);
  if (facts.length > 0) {
    changes.push(...facts);
    set.attributes = next.attributes;
  }
  if (next.popularity !== undefined && state.popularity !== next.popularity) {
    changes.push({ field: "popularity", before: state.popularity, after: next.popularity });
    set.popularity = next.popularity;
  }
  if (!state.checked && next.chineseName !== undefined && next.aliases !== undefined) {
    if (state.chineseName !== next.chineseName) {
      changes.push({ field: "chineseName", before: state.chineseName, after: next.chineseName });
      set.chineseName = next.chineseName;
    }
    if (!sameData(state.aliases, next.aliases)) {
      changes.push({ field: "aliases", before: state.aliases, after: next.aliases });
      set.aliases = next.aliases;
    }
  }
  return changes.length === 0 ? null : { workId: state.workId, changes, set };
}

// ---------- 唱片 ----------

/** 目录里一个唱片的版本（一个豆瓣条目）现在存着的资料。 */
export interface MusicState {
  editionId: string;
  // 记着原始资料的那一行
  rowId: string;
  subjectId: string;
  raw: Record<string, unknown>;
  // 版本现在存着的资料
  attributes: Record<string, unknown>;
  // 它挂着的那个作品的标题：版本名按它算（见 music-release.ts 的 withEditionName）
  workTitle: string;
  // 那个作品现在存着的资料。不给的是名下不止这一个条目的（见 store/subjects.ts 的 followsSubject）：不跟着这一个条目重算
  work?: WorkState;
}

/** 一个唱片的版本按现在的规则重算以后的样子，和它现在的样子差在哪儿。 */
export interface MusicPlan {
  editionId: string;
  // 记着原始资料的那一行（external_ids），原始资料写到它上面
  rowId: string;
  subjectId: string;
  // 唱片名，报出来用的
  title: string;
  changes: FieldChange[];
  // 重新套过规则以后的资料，照 importMusic 的写法
  next: {
    attributes: Record<string, unknown>;
    raw: Record<string, unknown>;
    // 作品跟着条目重算时才有（见 planWork）
    work?: WorkPlan;
  };
}

/**
 * 一个唱片的版本连同它的作品按现在的规则重算一遍。什么都不用改时返回 null。
 * 原始资料里没有唱片名的重算不了，也返回 null（见 musicFromRaw），调用方另外报出来。
 * 版本层的字段照 importMusic 的写法：条目的标题和作品的不一样时，版本名就是条目的标题。
 * 作品要改标题的话，版本名按改了以后的标题算。
 */
export function planMusic(state: MusicState): MusicPlan | null {
  const music = musicFromRaw(state.subjectId, state.raw);
  if (!music) return null;
  const release = toMusicRelease(music);
  // 和 importMusic 一样：原始资料按 mergeRaw 合，名次和流派标签留着
  const raw = release.mergeRaw(state.raw);
  const work = state.work ? planWork(state.work, release.work) : null;
  const attributes = withEditionName(release.attributes, raw.title, work?.set.title ?? state.workTitle);
  const changes: FieldChange[] = [
    ...changedFields("raw", state.raw, raw),
    ...changedFields("edition", state.attributes, attributes),
    ...(work?.changes ?? []).map((change) => ({ ...change, field: `work.${change.field}` })),
  ];
  if (changes.length === 0) return null;
  return {
    editionId: state.editionId,
    rowId: state.rowId,
    subjectId: state.subjectId,
    title: music.title,
    changes,
    next: { attributes, raw, work: work ?? undefined },
  };
}

// ---------- 书 ----------

/** 一个书的版本，装帧归过以后的样子。不用改时返回 null。 */
export interface BindingPlan {
  editionId: string;
  before: unknown;
  after: string | null;
  attributes: Record<string, unknown>;
}

/**
 * 版本上的装帧归到模板里的几种装帧上（见 douban/book.ts 的 normalizeBinding）。
 * 目录里存着的是当初从豆瓣上读到的写法：“平装16开”“Paperback”“コミック”，归不到一起的去掉。
 * 没有装帧、或者已经是归好的写法的，返回 null。
 */
export function planBinding(
  editionId: string,
  attributes: Record<string, unknown>,
): BindingPlan | null {
  if (typeof attributes.binding !== "string") return null;
  const after = normalizeBinding(attributes.binding);
  if (after === attributes.binding) return null;
  const next = { ...attributes };
  if (after === null) delete next.binding;
  else next.binding = after;
  return { editionId, before: attributes.binding, after, attributes: next };
}

/**
 * 一本书的作品按条目重算：标题和作者都是条目页上写的（同 douban/book.ts 的 toBookAttributes）。
 * 原始资料里没有书名的（很早以前导进来的）算不了，返回 null。书不记别的叫法，这一项不给。
 */
export function bookWork(raw: Record<string, unknown>): WorkFacts | null {
  const title = textOf(raw.title);
  if (!title) return null;
  return {
    title,
    attributes: sanitizeAttributes({ author: textOf(raw.author) }, BUILT_IN.book, "work"),
  };
}
