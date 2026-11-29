// LaunchBox 的游戏数据库：https://gamesdb.launchbox-app.com/Metadata.zip 解压出来的 Metadata.xml。
// 一个 <Game> 是“一个平台上的一个游戏”，它名下的封面（<GameImage>）按发售地区分，
// 所以整理出来是：一个平台上的一个地区是一个版本，各有各的封面；同名的条目归到同一个作品下。
// 这里只解析、整理，不发请求也不写库，所以可以拿小段的 XML 和现成的 JSON 来测。

import { CATEGORIES, FORMAT_KEY } from "../categories/registry.ts";
import type { Attributes } from "../categories/validation.ts";
import { sanitizeAttributes } from "./sanitize.ts";
import type { CatalogEditionInput } from "./store.ts";

/** 数据库的下载地址，记在原始资料里。 */
export const METADATA_URL = "https://gamesdb.launchbox-app.com/Metadata.zip";
/** 封面都在这个地址下，后面接文件名。 */
export const IMAGE_URL = "https://images.launchbox-app.com";
/** 来源的名字，记在外部编号上。 */
export const SOURCE = "launchbox";

/** Metadata.xml 里的一个 <Game>：一个平台上的一个游戏。 */
export interface LaunchBoxGame {
  databaseId: string;
  name: string;
  platform: string;
  // Released、Homebrew、ROM Hack、Unlicensed、Unreleased、DLC、Early Access。没填时是 null
  releaseType: string | null;
  // YYYY-MM-DD。只知道年份时是 null
  releaseDate: string | null;
  releaseYear: number | null;
  developer: string | null;
  publisher: string | null;
  genres: string | null;
  esrb: string | null;
  maxPlayers: number | null;
  cooperative: boolean | null;
  rating: number | null;
  ratingCount: number;
  overview: string | null;
  videoUrl: string | null;
  wikipediaUrl: string | null;
  steamAppId: string | null;
}

/** 一张封面：<GameImage> 里类型是 Box - Front 的那些。 */
export interface LaunchBoxCover {
  fileName: string | null;
  // 图片上标的发售地区，比如 North America、Japan。没标时是 null
  region: string | null;
  // 从 JSON 导入时可以直接给出封面的地址；不给就按文件名去 IMAGE_URL 取
  url?: string;
}

/** 一个条目，连同它名下的封面。 */
export interface LaunchBoxEntry extends LaunchBoxGame {
  covers: LaunchBoxCover[];
}

// ---------- 解析 ----------

// <Game> 里要读的字段，其余的跳过
const GAME_TAGS = new Set([
  "Name",
  "Platform",
  "ReleaseType",
  "ReleaseDate",
  "ReleaseYear",
  "Developer",
  "Publisher",
  "Genres",
  "ESRB",
  "MaxPlayers",
  "Cooperative",
  "CommunityRating",
  "CommunityRatingCount",
  "Overview",
  "VideoURL",
  "WikipediaURL",
  "SteamAppId",
  "DatabaseID",
]);

const COVER_TYPE = "Box - Front";

// 元素里的一个字段，独占一行：<名字>内容</名字>，或者 <名字 /> 表示空
const FIELD = /^<([A-Za-z]+)(?:\s*\/>|>(.*))$/;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** XML 里的 &amp;、&lt; 这类写法换回原来的字符。 */
function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(
    /&(#x[0-9a-f]+|#X[0-9A-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
    (whole: string, entity: string) => {
      if (entity[0] !== "#") return ENTITIES[entity];
      const code = /^#[xX]/.test(entity) ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    },
  );
}

/** 空白字符串当作没填。 */
const text = (fields: Record<string, string>, tag: string): string | null => {
  const value = fields[tag]?.trim();
  return value ? value : null;
};

const number = (fields: Record<string, string>, tag: string): number | null => {
  const value = text(fields, tag);
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

function toGame(fields: Record<string, string>): LaunchBoxGame | null {
  const databaseId = text(fields, "DatabaseID");
  if (!databaseId) return null;
  const date = text(fields, "ReleaseDate");
  const releaseDate = date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null;
  const releaseYear = number(fields, "ReleaseYear");
  const cooperative = text(fields, "Cooperative");
  return {
    databaseId,
    name: text(fields, "Name") ?? "",
    platform: text(fields, "Platform") ?? "",
    releaseType: text(fields, "ReleaseType"),
    // 有的带着时刻，只留日期
    releaseDate,
    releaseYear: releaseYear !== null && Number.isInteger(releaseYear) ? releaseYear : null,
    developer: text(fields, "Developer"),
    publisher: text(fields, "Publisher"),
    genres: text(fields, "Genres"),
    esrb: text(fields, "ESRB"),
    maxPlayers: number(fields, "MaxPlayers"),
    cooperative: cooperative === "true" ? true : cooperative === "false" ? false : null,
    rating: number(fields, "CommunityRating"),
    ratingCount: number(fields, "CommunityRatingCount") ?? 0,
    overview: text(fields, "Overview"),
    videoUrl: text(fields, "VideoURL"),
    wikipediaUrl: text(fields, "WikipediaURL"),
    steamAppId: text(fields, "SteamAppId"),
  };
}

/**
 * 一行一行地读 Metadata.xml，交出全部条目，每个带着它名下的封面。
 * 每个元素占一行；简介这类长文本会跨行，读到闭合标签才算完。
 */
export async function parseMetadata(lines: AsyncIterable<string>): Promise<LaunchBoxEntry[]> {
  const games: LaunchBoxGame[] = [];
  const covers = new Map<string, LaunchBoxCover[]>();
  // 现在读到哪个元素里了
  let element: "Game" | "GameImage" | null = null;
  let fields: Record<string, string> = {};
  let image: Record<string, string> = {};
  // 跨行的那个字段：名字，和已经读到的行
  let openTag: string | null = null;
  let buffer: string[] = [];

  for await (const line of lines) {
    if (openTag) {
      buffer.push(line);
      if (line.trimEnd().endsWith(`</${openTag}>`)) {
        const last = buffer[buffer.length - 1];
        const body = [...buffer.slice(0, -1), last.slice(0, last.lastIndexOf(`</${openTag}>`))];
        fields[openTag] = decodeEntities(body.join("\n"));
        openTag = null;
        buffer = [];
      }
      continue;
    }

    const trimmed = line.trim();
    if (element === "Game") {
      if (trimmed === "</Game>") {
        const game = toGame(fields);
        if (game) games.push(game);
        element = null;
        continue;
      }
    } else if (element === "GameImage") {
      if (trimmed === "</GameImage>") {
        if (image.Type === COVER_TYPE && image.DatabaseID) {
          const mine = covers.get(image.DatabaseID);
          const cover = { fileName: image.FileName || null, region: image.Region || null };
          if (mine) mine.push(cover);
          else covers.set(image.DatabaseID, [cover]);
        }
        element = null;
        continue;
      }
    } else {
      if (trimmed === "<Game>") {
        element = "Game";
        fields = {};
      } else if (trimmed === "<GameImage>") {
        element = "GameImage";
        image = {};
      }
      continue;
    }

    const match = FIELD.exec(trimmed);
    if (!match) continue;
    const [, tag, content] = match;
    if (element === "GameImage") {
      // 封面索引里的字段都只有一行
      image[tag] = content?.endsWith(`</${tag}>`) ? content.slice(0, -tag.length - 3) : (content ?? "");
      continue;
    }
    if (!GAME_TAGS.has(tag)) continue;
    if (content === undefined) {
      fields[tag] = "";
    } else if (content.endsWith(`</${tag}>`)) {
      fields[tag] = decodeEntities(content.slice(0, -tag.length - 3));
    } else {
      openTag = tag;
      buffer = [content];
    }
  }

  // 封面排在文件的后半截，所以等全读完再挂到条目上
  return games.map((game) => ({ ...game, covers: covers.get(game.databaseId) ?? [] }));
}

// ---------- 平台和地区 ----------

// LaunchBox 的平台名换成类别字段“平台”的取值。表里没有的平台（世嘉 MD、土星这些）字段允许自己填，就用 LaunchBox 的名字。
const PLATFORMS: Record<string, string> = {
  Windows: "pc",
  "Sony Playstation 5": "ps5",
  "Sony Playstation 4": "ps4",
  "Sony Playstation 3": "ps3",
  "Sony Playstation 2": "ps2",
  "Sony Playstation": "ps1",
  "Sony PSP": "psp",
  "Sony Playstation Vita": "vita",
  "Nintendo Switch 2": "switch2",
  "Nintendo Switch": "switch",
  "Nintendo Wii U": "wiiu",
  "Nintendo Wii": "wii",
  "Nintendo GameCube": "gamecube",
  "Nintendo 64": "n64",
  "Super Nintendo Entertainment System": "sfc",
  "Nintendo Entertainment System": "fc",
  "Nintendo 3DS": "3ds",
  "Nintendo DS": "nds",
  "Nintendo Game Boy Advance": "gba",
  "Nintendo Game Boy Color": "gbc",
  "Nintendo Game Boy": "gb",
  "Microsoft Xbox Series X/S": "xbox-series",
  "Microsoft Xbox One": "xbox-one",
  "Microsoft Xbox 360": "xbox360",
  "Microsoft Xbox": "xbox",
  "Sega Dreamcast": "dc",
  "Apple iOS": "ios",
  Android: "android",
};

// 封面上标的地区换成类别字段“地区”的取值：有候选项的用候选项（美版、日版……），其余的自己起名字。
// 这个字段允许自己填，写进去的就是显示出来的字。
const REGIONS: Record<string, string> = {
  China: "cn",
  "Hong Kong": "hk",
  Taiwan: "tw",
  Japan: "jp",
  Asia: "亚版",
  Korea: "kr",
  "North America": "us",
  "United States": "us",
  Canada: "加拿大版",
  Europe: "eu",
  "United Kingdom": "英版",
  Germany: "德版",
  France: "法版",
  Spain: "西版",
  Italy: "意版",
  "The Netherlands": "荷版",
  Sweden: "瑞典版",
  Norway: "挪威版",
  Finland: "芬兰版",
  Greece: "希腊版",
  Russia: "俄版",
  Brazil: "巴西版",
  "South America": "南美版",
  Australia: "澳版",
  Oceania: "大洋洲版",
  World: "global",
};

// 同一个条目有不止一张封面时按这个先后排：离自己近的地区在前。表里没有的排在后面，没标地区的排在最后。
const REGION_ORDER = [
  "China",
  "Hong Kong",
  "Taiwan",
  "Japan",
  "Asia",
  "Korea",
  "North America",
  "United States",
  "Canada",
  "Europe",
  "United Kingdom",
  "Germany",
  "France",
  "Spain",
  "Italy",
  "The Netherlands",
  "World",
  "Australia",
  "Oceania",
];

const regionRank = (region: string | null): number => {
  if (!region) return REGION_ORDER.length + 1;
  const index = REGION_ORDER.indexOf(region);
  return index === -1 ? REGION_ORDER.length : index;
};

const coverUrl = (cover: LaunchBoxCover | null): string | null =>
  cover ? (cover.url ?? (cover.fileName ? `${IMAGE_URL}/${cover.fileName}` : null)) : null;

/** 某个名字在表里的取值。表里没有的原样交回，当成自己填的。 */
function lookup(table: Record<string, string>, name: string): string {
  return Object.hasOwn(table, name) ? table[name] : name;
}

/** 这个地区在字段“地区”里的取值。没标地区时是 null。 */
const regionValue = (region: string | null): string | null => (region ? lookup(REGIONS, region) : null);

/**
 * 一个条目名下的封面按地区整理，离自己近的地区在前。
 * 一个地区只留一张；映射到同一个取值的地区（北美、美国）也只留一张。
 * 一张封面都没有时给出一个没有封面的占位，这个平台照样能选。
 */
function coversByRegion(entry: LaunchBoxEntry): { value: string | null; cover: LaunchBoxCover | null }[] {
  const seen = new Set<string>();
  const result: { value: string | null; cover: LaunchBoxCover }[] = [];
  for (const cover of [...entry.covers].sort((a, b) => regionRank(a.region) - regionRank(b.region))) {
    const value = regionValue(cover.region);
    if (seen.has(value ?? "")) continue;
    seen.add(value ?? "");
    result.push({ value, cover });
  }
  return result.length > 0 ? result : [{ value: null, cover: null }];
}

// ---------- 归成作品和版本 ----------

// 两个字母以上的罗马数字当阿拉伯数字：Final Fantasy VII 和 Final Fantasy 7 是同一个。
// 单个字母的不算，Mega Man X 和 Mega Man 10 是两个游戏。
const ROMAN: Record<string, string> = { II: "2", III: "3", IV: "4", VI: "6", VII: "7", VIII: "8", IX: "9" };

/**
 * 标题的“长相”，只用来判断两个条目是不是同一个作品：
 * 大小写、标点、空格、拉丁字母上的重音符号都不算，罗马数字和阿拉伯数字算同一个。
 */
export function titleKey(name: string): string {
  // 只去掉拉丁字母上的重音符号，日文假名上的浊点不动
  const plain = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0000-\u02af\u1e00-\u1eff]\p{M}+/gu, (letter) => letter[0]);
  return plain
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .map((word) => ROMAN[word.toUpperCase()] ?? word)
    .join(" ");
}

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

// 作品层：开发商、发行商、首发年份
function workAttributes(primary: LaunchBoxEntry): Attributes {
  return sanitizeAttributes(
    {
      developer: primary.developer ?? undefined,
      publisher: primary.publisher ?? undefined,
      firstReleaseYear: primary.releaseYear ?? primary.releaseDate?.slice(0, 4),
    },
    CATEGORIES.game,
    "work",
  );
}

// 版本层：平台、地区、发行日期。封面是实体的盒装，所以形态记实体
function editionAttributes(entry: LaunchBoxEntry, region: string | null): Attributes {
  return sanitizeAttributes(
    {
      [FORMAT_KEY]: "physical",
      platform: [lookup(PLATFORMS, entry.platform)],
      region: region ?? undefined,
      releaseDate: entry.releaseDate ?? undefined,
      storeId: entry.steamAppId ?? undefined,
    },
    CATEGORIES.game,
    "edition",
  );
}

function editionRaw(entry: LaunchBoxEntry, cover: LaunchBoxCover | null): Record<string, unknown> {
  return {
    name: entry.name,
    platform: entry.platform,
    region: cover?.region ?? null,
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
 * 一个作品的全部版本，按导入的先后排：平台按评分数从多到少，平台里地区按 REGION_ORDER。
 * 排在最前面的那个版本带着作品的封面，作品就有了自己的封面（在这个作品下自己新增版本、又没有封面时用它）。
 * group 是同一个作品的条目，排头的那个评分数最多；workExternalId 是这个作品在外部数据库里的编号。
 */
export function toEditions(group: LaunchBoxEntry[], workExternalId: string): CatalogEditionInput[] {
  const [primary] = group;
  const work: CatalogEditionInput["work"] = {
    category: "game",
    title: primary.name,
    attributes: workAttributes(primary),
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

  const editions: CatalogEditionInput[] = group.flatMap((entry) =>
    coversByRegion(entry).map(({ value, cover }) => ({
      source: SOURCE,
      externalId: `${entry.databaseId}:${value ?? "none"}`,
      attributes: editionAttributes(entry, value),
      coverUrl: coverUrl(cover),
      raw: editionRaw(entry, cover),
      workExternalId,
      work,
      workCoverUrl: null,
    })),
  );
  // 作品的封面：先看评分数最多的那个条目，它一张封面都没有时再用别的条目的
  const workCover = editions.map((edition) => edition.coverUrl).find(Boolean) ?? null;
  editions[0].workCoverUrl = workCover;
  return editions;
}
