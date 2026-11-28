// IGDB 的接口和字段映射。这里只拼请求、整理响应，不发请求也不写库，方便测。

import {
  CATEGORIES,
  findField,
  type CategoryId,
} from "../categories/registry.ts";
import type { Attributes } from "../categories/validation.ts";
import { sanitizeAttributes } from "./sanitize.ts";

const IGDB_API = "https://api.igdb.com/v4";
const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const IMAGE_URL = "https://images.igdb.com/igdb/image/upload";

/** 接口要的两样东西：应用的 Client ID 和一个访问令牌。 */
export interface IgdbAuth {
  clientId: string;
  accessToken: string;
}

export interface IgdbGame {
  id: number;
  name: string;
  slug?: string;
  // Unix 时间戳，单位是秒
  first_release_date?: number | null;
  summary?: string | null;
  total_rating?: number | null;
  total_rating_count?: number | null;
  collection?: { id: number; name: string } | null;
  franchise?: { id: number; name: string } | null;
  involved_companies?: {
    developer?: boolean;
    publisher?: boolean;
    company?: { name: string } | null;
  }[] | null;
  cover?: { image_id: string; width?: number; height?: number } | null;
  platforms?: number[] | null;
}

export interface IgdbPlatform {
  id: number;
  name: string;
  abbreviation?: string | null;
  alternative_name?: string | null;
}

export interface IgdbLocalization {
  game: number;
  name: string;
  region?: number | null;
}

/** 换一个访问令牌，能用两个多月。 */
export async function fetchIgdbToken(
  clientId: string,
  clientSecret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const response = await fetchImpl(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "client_credentials",
    }),
  });
  if (!response.ok) throw new Error(`获取 IGDB 的访问令牌失败（${response.status}）`);
  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("IGDB 没有返回访问令牌");
  return data.access_token;
}

/** 发一条查询。IGDB 的查询语句直接放在请求体里。 */
export async function igdbQuery<T>(
  auth: IgdbAuth,
  endpoint: string,
  query: string,
  fetchImpl: typeof fetch = fetch,
): Promise<T[]> {
  const response = await fetchImpl(`${IGDB_API}/${endpoint}`, {
    method: "POST",
    headers: {
      "Client-ID": auth.clientId,
      Authorization: `Bearer ${auth.accessToken}`,
    },
    body: query,
  });
  if (response.status === 429) throw new Error("IGDB 说请求太频繁了，歇一会儿再跑");
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 200);
    throw new Error(`IGDB 查询 ${endpoint} 失败（${response.status}）${detail}`);
  }
  return (await response.json()) as T[];
}

// ---------- 查询语句 ----------

const GAME_FIELDS = [
  "name",
  "slug",
  "first_release_date",
  "summary",
  "total_rating",
  "total_rating_count",
  "collection.name",
  "franchise.name",
  "involved_companies.developer",
  "involved_companies.publisher",
  "involved_companies.company.name",
  "cover.image_id",
  "cover.width",
  "cover.height",
  "platforms",
].join(",");

// 只要正篇。资料片、DLC 这类挂在别的游戏下面的，以及“年度版”这样的变体，都不算一个新作品。
const MAIN_GAMES = "where category = 0 & version_parent = null & parent_game = null";

/** 按评分数从多到少列出游戏。评分数多的就是热门的。 */
export function popularGamesQuery(limit: number, offset: number): string {
  return `fields ${GAME_FIELDS}; ${MAIN_GAMES}; sort total_rating_count desc; limit ${limit}; offset ${offset};`;
}

/** 按名字搜。查询语句里不能带引号、反斜杠和分号，先去掉。 */
export function searchGamesQuery(search: string, limit = 50): string {
  const term = search.replace(/["\\;]/g, " ").trim();
  return `search "${term}"; fields ${GAME_FIELDS}; ${MAIN_GAMES}; limit ${limit};`;
}

export function gamesByIdsQuery(ids: number[]): string {
  return `fields ${GAME_FIELDS}; where id = (${ids.join(",")});`;
}

export function platformsQuery(): string {
  return "fields abbreviation,alternative_name,name; limit 500;";
}

export function localizationsQuery(ids: number[]): string {
  return `fields game,name,region; where game = (${ids.join(",")});`;
}

/** 封面地址。cover_big_2x 是最大的竖版封面，宽 528。 */
export function coverUrl(imageId: string | null | undefined): string | null {
  return imageId ? `${IMAGE_URL}/t_cover_big_2x/${imageId}.jpg` : null;
}

// ---------- 平台 ----------

// IGDB 平台的简称或名字，对应到类别字段“平台”的取值。同一个取值可能有几种写法。
const PLATFORM_ALIASES: Record<string, readonly string[]> = {
  ps5: ["PS5"],
  ps4: ["PS4"],
  ps3: ["PS3"],
  ps2: ["PS2"],
  ps1: ["PS", "PlayStation"],
  psp: ["PSP"],
  vita: ["PS Vita"],
  switch2: ["Switch 2", "Nintendo Switch 2"],
  switch: ["Switch", "Nintendo Switch"],
  wiiu: ["Wii U"],
  wii: ["Wii"],
  gamecube: ["GC", "GameCube", "Nintendo GameCube"],
  n64: ["N64", "Nintendo 64"],
  sfc: ["SNES", "Super Nintendo Entertainment System"],
  fc: ["NES", "Nintendo Entertainment System"],
  "3ds": ["3DS", "Nintendo 3DS"],
  nds: ["DS", "Nintendo DS"],
  gba: ["GBA"],
  gbc: ["GBC"],
  gb: ["GB"],
  "xbox-series": ["Xbox Series X|S", "Xbox Series"],
  "xbox-one": ["Xbox One"],
  xbox360: ["Xbox 360"],
  xbox: ["Xbox"],
  dc: ["DC", "Dreamcast"],
  ios: ["iOS"],
  android: ["Android"],
  // Mac 和 Linux 也算 PC
  pc: ["PC (Microsoft Windows)", "Microsoft Windows", "Windows", "Mac", "Linux", "PC"],
};

const platformValues: ReadonlySet<string> = new Set(
  findField(CATEGORIES.game, "edition", "platform")?.options?.map((option) => option.value),
);

/**
 * IGDB 的平台换成类别字段里的取值，比如 PlayStation 5 换成 ps5。
 * 没有对应的取值时返回 null，这时只在原始资料里记下 IGDB 的名字。
 */
export function platformValue(platform: IgdbPlatform): string | null {
  const keys = [platform.abbreviation, platform.name, platform.alternative_name]
    .filter((key): key is string => Boolean(key))
    .map((key) => key.trim().toLowerCase());
  const entry = Object.entries(PLATFORM_ALIASES).find(([value, aliases]) =>
    platformValues.has(value) && aliases.some((alias) => keys.includes(alias.toLowerCase())),
  );
  return entry?.[0] ?? null;
}

// ---------- 本地化的名字 ----------

// GameLocalization 的地区编号和发售地区是同一套，6 是中国。拿到凭据后要对一下真实数据。
const REGION_CHINA = 6;
const CJK = /[\u4e00-\u9fff]/;
const KANA = /[\u3040-\u30ff]/;

/**
 * 这个游戏的中文名。先找标了中国区的，没有就退一步：
 * 找带汉字、但不是日文假名的名字。都找不到返回 null。
 */
export function pickChineseName(localizations: IgdbLocalization[], game: IgdbGame): string | null {
  const mine = localizations.filter((item) => item.game === game.id && item.name.trim() !== "");
  return (
    mine.find((item) => item.region === REGION_CHINA)?.name ??
    mine.map((item) => item.name).find((name) => CJK.test(name) && !KANA.test(name)) ??
    null
  );
}

// ---------- 映射成作品 ----------

/** 准备写进公共目录的一个作品。 */
export interface CatalogWorkInput {
  category: CategoryId;
  title: string;
  attributes: Attributes;
  popularity: number | null;
  source: string;
  externalId: string;
  coverUrl: string | null;
  // 表单字段放不下的资料，比如各平台的编号和原始的外文名
  raw: Record<string, unknown>;
  // 之前导过时，用它把旧资料里这次没读到的部分留下来。不给就直接用新的覆盖
  mergeRaw?: (previous: Record<string, unknown>) => Record<string, unknown>;
}

/** 一个 IGDB 游戏映射成游戏类别的一个作品。 */
export function toCatalogWork(
  game: IgdbGame,
  {
    chineseName = null,
    platforms = new Map<number, IgdbPlatform>(),
  }: { chineseName?: string | null; platforms?: Map<number, IgdbPlatform> } = {},
): CatalogWorkInput {
  const companies = game.involved_companies ?? [];
  const named = (role: "developer" | "publisher") =>
    companies
      .filter((company) => company[role] && company.company?.name)
      .map((company) => company.company?.name)
      .join("、");

  const attributes = sanitizeAttributes(
    {
      series: game.collection?.name ?? game.franchise?.name ?? undefined,
      developer: named("developer") || undefined,
      publisher: named("publisher") || undefined,
      firstReleaseYear: game.first_release_date
        ? new Date(game.first_release_date * 1000).getUTCFullYear()
        : undefined,
    },
    CATEGORIES.game,
    "work",
  );

  return {
    category: "game",
    title: chineseName ?? game.name,
    attributes,
    popularity: game.total_rating_count ?? null,
    source: "igdb",
    externalId: String(game.id),
    coverUrl: coverUrl(game.cover?.image_id),
    raw: {
      name: game.name,
      chineseName,
      slug: game.slug,
      summary: game.summary,
      rating: game.total_rating,
      ratingCount: game.total_rating_count,
      firstReleaseDate: game.first_release_date,
      platforms: (game.platforms ?? []).map((id) => {
        const platform = platforms.get(id);
        return {
          igdbId: id,
          name: platform?.name ?? null,
          value: platform ? platformValue(platform) : null,
        };
      }),
    },
  };
}
