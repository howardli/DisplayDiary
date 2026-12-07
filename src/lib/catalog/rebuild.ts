// catalog:rebuild 的规则：导入脚本里的解析规则改了以后，按目录里存着的原始资料把公共目录重算一遍。
// 不访问任何网站，只用库里存着的资料，所以不连数据库也能测。读库、写库在 scripts/catalog-rebuild.mts。
//
//   唱片：按当初从豆瓣读到的资料（external_ids.raw）重新算流派和说明，补上版本层的形态、媒体格式、版本名、发行日期、厂牌、条形码；
//         同一张专辑分在几个作品下的并到一起（规则见 music-albums.ts），作品的艺术家、专辑类型、首发年份、流派、别名跟着重算
//   书：装帧归到模板里的几种装帧上；作品的作者按名下评价人数最多的那个版本重算（见 book-works.ts）；
//       书名一样、作者是同一个人的作品并到一起
// 游戏不在这儿：它们的资料在 LaunchBox 的数据包里，用 catalog:games -- --refresh 重套。

import { normalizeBinding } from "./douban/book.ts";
import { withEditionName } from "./music-albums.ts";
import { samePerson, normalizeKey } from "../works/title-keys.ts";
import { sameData } from "./store/lookup.ts";
import { musicFromRaw, toMusicRelease } from "./douban/music-release.ts";

/** 一项资料的前后：“哪个字段：原来的 → 现在的”。字段带着它在哪一层，比如 edition.releaseDate、raw.genre。 */
export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

/** 报出来时怎么写一项的值：没有就是“（没有）”，别的照 JSON 的写法。 */
export const showValue = (value: unknown): string =>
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

// ---------- 唱片 ----------

/** 目录里一个唱片的版本（一个豆瓣条目）现在存着的资料。 */
export interface MusicState {
  editionId: string;
  // 它现在挂在哪个作品下
  workId: string;
  // 它最后挂的那个作品的标题：版本名按它算（见 music-albums.ts 的 editionNameOf）。
  // 重算后这个版本要挪到别的作品下时，是挪过去以后那个作品的标题，调用方给进来
  workTitle: string;
  // 这个条目在豆瓣上的编号，和记着它的原始资料的那一行
  subjectId: string;
  rowId: string;
  raw: Record<string, unknown>;
  // 版本现在存着的资料
  attributes: Record<string, unknown>;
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
  };
}

/**
 * 一个唱片的版本按现在的规则重算一遍。什么都不用改时返回 null。
 * 原始资料里没有唱片名的重算不了，也返回 null（见 musicFromRaw），调用方另外报出来。
 * 作品不在这儿算：标题、艺术家、专辑类型、首发年份、流派、热度按名下的版本算，归完专辑一起写（见 music-albums.ts 的 planAlbums）。
 */
export function planMusic(state: MusicState): MusicPlan | null {
  const music = musicFromRaw(state.subjectId, state.raw);
  if (!music) return null;
  const release = toMusicRelease(music);
  // 和 importMusic 一样：原始资料按 mergeRaw 合，名次和流派标签留着
  const raw = release.mergeRaw(state.raw);
  // 版本层的字段照 importMusic 的写法：条目的标题和作品的不一样时，版本名就是条目的标题
  const attributes = withEditionName(release.attributes, raw.title, state.workTitle);
  const changes: FieldChange[] = [
    ...changedFields("raw", state.raw, raw),
    ...changedFields("edition", state.attributes, attributes),
  ];
  if (changes.length === 0) return null;
  return {
    editionId: state.editionId,
    rowId: state.rowId,
    subjectId: state.subjectId,
    title: music.title,
    changes,
    next: { attributes, raw },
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

/** 目录里一个书的作品，并到一起时用得着的几项。 */
export interface BookWork {
  id: string;
  title: string;
  author: string | null;
  // 名下各个公共版本自己的作者：读过条目页的版本，原始资料里才有（见 store/books.ts 的 importBook）；早先导进来的没有
  editionAuthors: readonly string[];
  popularity: number | null;
  // 名下有几个版本
  editions: number;
  createdAt: Date;
}

/** 同一本书分成了几个作品：留下哪个、并掉哪几个。 */
export interface BookMerge {
  keep: BookWork;
  removed: BookWork[];
  // 留下的那个作品的热度：几个里最大的（同 importBook 给已有的作品挂版本时的规矩）
  popularity: number | null;
}

/**
 * 公共目录里的书，书名、作者一样的作品是同一本书（怎么算一样见 store/books.ts 的 findPublicBookWork，导入时按同一个规矩找）：
 * 书名只差标点、空白的，作者是同一个人的（写法可以不一样，见 title-keys.ts 的 samePerson），都算同一本。
 * 作者不只看作品上记的那一个，名下各个版本自己的作者也算：同一本书的不同版本，作者的写法一个只有中文名、
 * 另一个中文名英文名都写，还有的只写了英文名，拿各版本自己的作者比，两头才连得起来（只看作品上的那一个，连不到）。
 * 留下热度最大的那个（一样热时留版本多的、再留先导进来的），别的并进来。
 * 名下一个作者都认不出的作品不并：没有作者就没法确认是同一本书。交回的每一组里 removed 至少有一个。
 */
export function groupBooks(works: readonly BookWork[]): BookMerge[] {
  // 一个作品名下认识的所有作者
  const authorsOf = (work: BookWork): readonly (string | null)[] => [work.author, ...work.editionAuthors];
  // 书名一样的放在一桶里，再两两比作者：作者的写法可以不一样，不能拿“书名|作者”当键分组
  const byTitle = new Map<string, BookWork[]>();
  for (const work of works) {
    if (authorsOf(work).every((author) => !author)) continue;
    const key = normalizeKey(work.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), work]);
  }
  const groups: BookWork[][] = [];
  for (const bucket of byTitle.values()) {
    // 并查集：A 和 B 的作者是同一个人、B 和 C 也是时，三本并成一组
    const parent = bucket.map((_, index) => index);
    const find = (index: number): number => {
      while (parent[index] !== index) {
        parent[index] = parent[parent[index]];
        index = parent[index];
      }
      return index;
    };
    bucket.forEach((mine, i) =>
      bucket.forEach((theirs, j) => {
        if (i >= j) return;
        const same = authorsOf(mine).some((a) => authorsOf(theirs).some((b) => a && b && samePerson(a, b)));
        if (same) parent[find(i)] = find(j);
      }),
    );
    const merged = new Map<number, BookWork[]>();
    bucket.forEach((work, index) => {
      const root = find(index);
      merged.set(root, [...(merged.get(root) ?? []), work]);
    });
    groups.push(...[...merged.values()].filter((group) => group.length > 1));
  }
  return groups.map((group) => {
      const [keep, ...rest] = [...group].sort(
        (a, b) =>
          (b.popularity ?? 0) - (a.popularity ?? 0) ||
          b.editions - a.editions ||
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      );
      const most = Math.max(...group.map((work) => work.popularity ?? 0));
      return { keep, removed: rest, popularity: most > 0 ? most : null };
    });
}
