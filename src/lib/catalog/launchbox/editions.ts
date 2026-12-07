// 把 LaunchBox 的条目归成作品和版本：同名的条目归到同一个作品下，一个平台算一个版本，
// 整理成要写进公共目录的 CatalogEditionInput（见 store/editions.ts 的 importEdition）。这里只整理、不写库。
import type { Attributes } from "../../templates/validation.ts";
import { sanitizeAttributes } from "../sanitize.ts";
import { titleKey } from "../../works/title-keys.ts";
import type { CatalogEditionInput } from "../store/editions.ts";
import { BUILT_IN } from "../../templates/built-in.ts";
import { FORMAT_KEY } from "../../templates/definition.ts";
import { METADATA_URL, SOURCE, type LaunchBoxCover, type LaunchBoxEntry } from "./metadata.ts";
import { COMPUTER_PLATFORMS, PLATFORMS, lookup } from "./platforms.ts";
import { coverUrl, pickCover } from "./covers.ts";

/**
 * 每个标题在整份数据库里编号最小的那个条目，当作品的编号用。
 * 新条目的编号只会越来越大，所以换一批导入、以后再导，同一个作品的编号都不变。
 */
export function workIds(games: LaunchBoxEntry[]): Map<string, string> {
  const ids = new Map<string, string>();
  for (const game of games) {
    const key = titleKey(game.name);
    const known = ids.get(key);
    if (!known || Number(game.databaseId) < Number(known)) ids.set(key, game.databaseId);
  }
  return ids;
}

/**
 * 一个作品的标题：名下各条目里写得最多的那个拼法。同一个游戏在各个平台的条目名字常常只是拼法上有一点不一样
 * （Streets of Rage 2 和 Streets of Rage II、Earthbound 和 EarthBound），而评分数每天都有人改：
 * 取评分数最多的那个条目的名字，作品的标题会跟着评分数换来换去，藏品的标题也跟着改。
 * 写得一样多时用评分数最多的那个条目的：group 是按评分数从多到少排好的（见 groupByTitle），先遇到的就是。
 */
export function workTitle(group: readonly LaunchBoxEntry[]): string {
  const spelled = new Map<string, number>();
  for (const entry of group) spelled.set(entry.name, (spelled.get(entry.name) ?? 0) + 1);
  const count = (entry: LaunchBoxEntry) => spelled.get(entry.name) ?? 0;
  return group.reduce((most, entry) => (count(entry) > count(most) ? entry : most), group[0]).name;
}

/**
 * 一个条目导进来之后是一个版本，版本在外部数据库里的编号：条目的编号后面接上“:edition”，
 * 和作品自己的编号（就是条目的编号）分开。
 */
export const editionExternalId = (entry: Pick<LaunchBoxEntry, "databaseId">): string =>
  `${entry.databaseId}:edition`;

// 评分数多的在前；一样多时编号小的在前，每次排出来都一样
export const popularFirst = (a: LaunchBoxEntry, b: LaunchBoxEntry) =>
  b.ratingCount - a.ratingCount || Number(a.databaseId) - Number(b.databaseId);

/**
 * 把条目按标题归成作品。每组是一个作品，评分数最多的条目排在前面；
 * 组和组之间也按这个评分数从多到少排，热门的先导。
 */
export function groupByTitle(entries: LaunchBoxEntry[]): LaunchBoxEntry[][] {
  const groups = new Map<string, LaunchBoxEntry[]>();
  for (const entry of entries) {
    const key = titleKey(entry.name);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups.values()]
    .map((group) => [...group].sort(popularFirst))
    .sort((a, b) => popularFirst(a[0], b[0]) || a[0].name.localeCompare(b[0].name));
}

// 电子游戏是 1950 年代以后才有的；LaunchBox 上有把日期填错的（1924 年、2033 年）
const FIRST_GAME_YEAR = 1950;

/** 这个日期可信：不早于 1950 年，不晚于明年。不可信的不采信，当作没有。 */
export function plausibleDate(date: string | null | undefined): boolean {
  const year = Number(date?.slice(0, 4));
  return (
    /^\d{4}/.test(date ?? "") &&
    Number.isInteger(year) &&
    year >= FIRST_GAME_YEAR &&
    year <= new Date().getFullYear() + 1
  );
}

// 作品层：开发商取评分数最多的那个条目的；首发年份是作品自己的，见下。
// 发行商在版本层：同一个游戏在各个平台是不同的发行商发的（Pac-Man 在 FC 上是 Namcot，在 2600 上是 Atari），
// 书的出版社、唱片的厂牌一样记在版本上
function workAttributes(group: LaunchBoxEntry[]): Attributes {
  const [primary] = group;
  // LaunchBox 里只有条目（版本）的日期，没有作品自己的：首发年份就是各版本里最早的那一年，
  // 不是评分数最多的那个版本的。评分数最多的多半是后来移植的那一版，比最早的那一版晚好几年。
  // 年份从版本上记着的那个发行日期来：两处是同一个日子，作品的首发年份才不会晚于名下某个版本的日期
  // （LaunchBox 的年份字段偶尔和日期对不上：日期是 1998-12-23，年份写 1999）。日期不可信时才用年份字段；
  // 一个版本都没有年份时就没有首发年份。
  const years = group.flatMap((entry): number[] => {
    const date = plausibleDate(entry.releaseDate) ? entry.releaseDate : null;
    const year: number | null = date === null ? entry.releaseYear : Number(date.slice(0, 4));
    // 填错了的日期（1924 年）不算，不然首发年份跟着错
    return year !== null && Number.isInteger(year) && plausibleDate(String(year)) ? [year] : [];
  });
  return sanitizeAttributes(
    {
      developer: primary.developer ?? undefined,
      firstReleaseYear: years.length > 0 ? Math.min(...years) : undefined,
    },
    BUILT_IN.game,
    "work",
  );
}

// 版本层：平台、发行商、发行日期。主机和掌机上的条目是实体的卡带、光盘，形态记实体；
// 电脑上的分不出零售的盒装还是数字版（Windows 的条目多半还带着 Steam 的编号），形态不替它选（见 COMPUTER_PLATFORMS）
function editionAttributes(entry: LaunchBoxEntry, computers: ReadonlySet<string>): Attributes {
  return sanitizeAttributes(
    {
      ...(computers.has(entry.platform) ? {} : { [FORMAT_KEY]: "physical" }),
      platform: [lookup(PLATFORMS, entry.platform)],
      publisher: entry.publisher ?? undefined,
      // 填错了的日期（1924 年、2033 年）不写
      releaseDate: plausibleDate(entry.releaseDate) ? entry.releaseDate : undefined,
      storeId: entry.steamAppId ?? undefined,
    },
    BUILT_IN.game,
    "edition",
  );
}

function editionRaw(entry: LaunchBoxEntry, cover: LaunchBoxCover | null): Record<string, unknown> {
  return {
    name: entry.name,
    platform: entry.platform,
    // 用的那张封面是哪个地区的。它不是版本的地区：一个平台是一个版本，不分地区，版本的“地区”字段留给录入的人
    coverRegion: cover?.region ?? null,
    coverUrl: coverUrl(cover),
    releaseType: entry.releaseType,
    releaseDate: entry.releaseDate,
    releaseYear: entry.releaseYear,
    developer: entry.developer,
    publisher: entry.publisher,
    genres: entry.genres,
    esrb: entry.esrb,
    maxPlayers: entry.maxPlayers,
    cooperative: entry.cooperative,
    rating: entry.rating,
    ratingCount: entry.ratingCount,
    videoUrl: entry.videoUrl,
    wikipediaUrl: entry.wikipediaUrl,
    steamAppId: entry.steamAppId,
  };
}

/**
 * 一个作品的全部版本，一个平台一个，按评分数从多到少排；每个版本的封面挑的是离自己近的地区的。
 * 作品自己不存封面：界面上给它显示的图取它最早的那个有封面的版本，一般就是排在最前面的这个版本。
 * group 是同一个作品的条目，排头的那个评分数最多；workExternalId 是这个作品在外部数据库里的编号。
 * 作品的标题取各条目里写得最多的拼法（见 workTitle）；中文名和别名不在这里：来源的数据里没有，
 * 它是目录自己的资料（见 catalog:aliases --apply）。
 * computers 是电脑平台，这些上的条目不写形态（见 COMPUTER_PLATFORMS）。
 */
export function toEditions(
  group: LaunchBoxEntry[],
  workExternalId: string,
  computers: ReadonlySet<string> = new Set(COMPUTER_PLATFORMS),
): CatalogEditionInput[] {
  const [primary] = group;
  const work: CatalogEditionInput["work"] = {
    templateId: "game",
    title: workTitle(group),
    attributes: workAttributes(group),
    popularity: primary.ratingCount,
    raw: {
      name: primary.name,
      databaseIds: group.map((entry) => entry.databaseId),
      platforms: group.map((entry) => entry.platform),
      source: METADATA_URL,
      releaseType: primary.releaseType,
      releaseDate: primary.releaseDate,
      releaseYear: primary.releaseYear,
      developer: primary.developer,
      publisher: primary.publisher,
      genres: primary.genres,
      esrb: primary.esrb,
      maxPlayers: primary.maxPlayers,
      cooperative: primary.cooperative,
      rating: primary.rating,
      ratingCount: primary.ratingCount,
      overview: primary.overview,
      videoUrl: primary.videoUrl,
      wikipediaUrl: primary.wikipediaUrl,
      steamAppId: primary.steamAppId,
    },
  };

  // 一个条目是一个版本。编号在条目的编号后面接上“:edition”，和作品自己的编号（就是条目的编号）分开
  const editions: CatalogEditionInput[] = group.map((entry) => {
    const cover = pickCover(entry);
    return {
      source: SOURCE,
      externalId: editionExternalId(entry),
      attributes: editionAttributes(entry, computers),
      coverUrl: coverUrl(cover),
      raw: editionRaw(entry, cover),
      workExternalId,
      work,
    };
  });
  return editions;
}
