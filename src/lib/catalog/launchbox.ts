// LaunchBox 的游戏数据库：https://gamesdb.launchbox-app.com/Metadata.zip 解压出来的 Metadata.xml。
// 一个 <Game> 是“一个平台上的一个游戏”，它名下的封面（<GameImage>）是各个地区的盒装。
// 一个平台算一个版本，封面只取一张，挑离自己近的地区的；同名的条目归到同一个作品下。
// 这里只解析、整理，不发请求也不写库，所以可以拿小段的 XML 和现成的 JSON 来测。

import { BUILT_IN, FORMAT_KEY } from "../templates/registry.ts";
import type { Attributes } from "../templates/validation.ts";
import { sanitizeAttributes } from "./sanitize.ts";
import { titleKey } from "./title-keys.ts";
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

/**
 * 读 Platforms.xml，交出每个平台的类别（Consoles、Handhelds、Computers、Mobile、Arcade、Pinball）。
 * 每个 <Platform> 里只读名字和类别。
 */
export async function parsePlatforms(
  lines: AsyncIterable<string>,
): Promise<Map<string, string>> {
  const platforms = new Map<string, string>();
  let fields: Record<string, string> = {};
  let inPlatform = false;
  for await (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "<Platform>") {
      inPlatform = true;
      fields = {};
      continue;
    }
    if (!inPlatform) continue;
    if (trimmed === "</Platform>") {
      if (fields.Name && fields.Category) platforms.set(fields.Name, fields.Category);
      inPlatform = false;
      continue;
    }
    const match = FIELD.exec(trimmed);
    // 名字和类别都只有一行
    if (match && (match[1] === "Name" || match[1] === "Category")) {
      fields[match[1]] = decodeEntities((match[2] ?? "").replace(`</${match[1]}>`, ""));
    }
  }
  return platforms;
}

// ---------- 平台和封面 ----------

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
  // 怀旧的主机、掌机。名单和取值见 registry.ts 的 GAME_PLATFORMS，这里的键是 LaunchBox 自己的平台名
  "Sega Saturn": "saturn",
  "Sega Genesis": "megadrive",
  "Sega Master System": "sms",
  "Sega Game Gear": "gamegear",
  "Sega CD": "segacd",
  "Sega 32X": "32x",
  "Sega CD 32X": "segacd32x",
  "Sega SG-1000": "sg1000",
  "Sega SC-3000": "sc3000",
  "Sega Pico": "pico",
  "Nintendo Famicom Disk System": "fds",
  "Nintendo Satellaview": "satellaview",
  "Nintendo 64DD": "64dd",
  "Nintendo Virtual Boy": "virtualboy",
  "Nintendo Game & Watch": "gameandwatch",
  "Nintendo Pokemon Mini": "pokemonmini",
  "Sony PocketStation": "pocketstation",
  "Sony PSP Minis": "psp",
  "3DO Interactive Multiplayer": "3do",
  "NEC TurboGrafx-16": "pce",
  "NEC TurboGrafx-CD": "pce-cd",
  "PC Engine SuperGrafx": "supergrafx",
  "NEC PC-FX": "pcfx",
  "SNK Neo Geo AES": "neogeo-aes",
  "SNK Neo Geo CD": "neogeo-cd",
  "SNK Neo Geo Pocket": "ngp",
  "SNK Neo Geo Pocket Color": "ngpc",
  WonderSwan: "wonderswan",
  "WonderSwan Color": "wonderswan-color",
  "Nokia N-Gage": "ngage",
  "GamePark GP32": "gp32",
  "Tapwave Zodiac": "zodiac",
  "Sega Dreamcast VMU": "vmu",
  "Atari 2600": "atari2600",
  "Atari 5200": "atari5200",
  "Atari 7800": "atari7800",
  "Atari XEGS": "atari-xegs",
  "Atari Jaguar": "jaguar",
  "Atari Jaguar CD": "jaguar-cd",
  "Atari Lynx": "lynx",
  ColecoVision: "colecovision",
  "Coleco ADAM": "adam",
  "Mattel Intellivision": "intellivision",
  "Magnavox Odyssey": "odyssey",
  "Magnavox Odyssey 2": "odyssey2",
  "Philips CD-i": "cdi",
  "Philips Videopac+": "videopac",
  "Fairchild Channel F": "channelf",
  "Emerson Arcadia 2001": "arcadia2001",
  "Bally Astrocade": "astrocade",
  "GCE Vectrex": "vectrex",
  "RCA Studio II": "studio2",
  "Entex Adventure Vision": "adventurevision",
  "Watara Supervision": "supervision",
  "Hartung Game Master": "gamemaster",
  "Tiger Game.com": "gamecom",
  "Mega Duck": "megaduck",
  "Epoch Game Pocket Computer": "gamepocket",
  "Epoch Super Cassette Vision": "scv",
  "Bandai Super Vision 8000": "supervision8000",
  "Casio PV-1000": "pv1000",
  "Casio Loopy": "loopy",
  "VTech CreatiVision": "creativision",
  "VTech V.Smile": "vsmile",
  "VTech Socrates": "socrates",
  "Pioneer LaserActive": "laseractive",
  "WoW Action Max": "actionmax",
  "Mattel HyperScan": "hyperscan",
  GameWave: "gamewave",
  "Game Wave Family Entertainment System": "gamewave",
  XaviXPORT: "xavixport",
  "Funtech Super Acan": "acan",
  Nuon: "nuon",
  Ouya: "ouya",
  "Interton VC 4000": "vc4000",
  "APF Imagination Machine": "apf",
  "Othello Multivision": "othello-multivision",
  Arcade: "arcade",
  "Taito Type X": "taito-typex",
  "Sega Model 2": "segamodel2",
  // 别的电脑和虚拟的机器
  "Apple Mac OS": "mac",
  "MS-DOS": "dos",
  "Windows 3.X": "win31",
  "Apple II": "apple2",
  "Commodore 64": "c64",
  "Commodore VIC-20": "vic20",
  "Commodore Plus 4": "plus4",
  "Commodore Amiga": "amiga",
  "Commodore Amiga CD32": "amigacd32",
  "Sinclair ZX Spectrum": "zxspectrum",
  "Amstrad CPC": "amstrad-cpc",
  "Amstrad GX4000": "gx4000",
  "Microsoft MSX": "msx",
  "Microsoft MSX2": "msx2",
  "NEC PC-8801": "pc88",
  "NEC PC-9801": "pc98",
  "Sharp X1": "sharp-x1",
  "Fujitsu FM-7": "fm7",
  "Fujitsu FM Towns Marty": "fmtowns-marty",
  "Atari 800": "atari8bit",
  "Atari ST": "atarist",
  "Texas Instruments TI 99/4A": "ti994a",
  "TRS-80 Color Computer": "coco",
  "BBC Microcomputer System": "bbcmicro",
  ScummVM: "scummvm",
  "PICO-8": "pico8",
  "WASM-4": "wasm4",
  Arduboy: "arduboy",
  "Web Browser": "web",
};

// ---------- 封面按地区挑 ----------

// 封面上标的是发售地区，比如 North America、Japan。大陆玩家在各个平台上买得最多的版本不一样，所以地区的先后跟着平台走：
// 电脑、Xbox、PS3/PS4/PS5、MD 这些平台上买得最多的是港版。LaunchBox 里标“香港”的封面很少（23 个条目），
// 而港版的封面和美版是同一张图，所以这些平台上欧美在前；
// 任天堂的全部机器和掌机、PSP/PSV、PS1/PS2、土星和 Dreamcast 上买得最多的是日版，日本排到欧美前面（见 japanCoverFirst）。
// 国行、港版、台版在所有平台上都在最前面。LaunchBox 的数据里现在没有标“台湾”的封面，留着是以后有了也排得上。

// 这些平台上大陆玩家买得最多的是日版。任天堂的机器名字都以 Nintendo 开头（超任除外），不用一个个列
const JAPAN_COVER_PLATFORMS: readonly string[] = [
  "Sony Playstation",
  "Sony Playstation 2",
  "Sony PSP",
  "Sony PSP Minis",
  "Sony Playstation Vita",
  "Sony PocketStation",
  "Sega Saturn",
  "Sega Dreamcast",
];

/** 这个平台的封面要不要日版优先。 */
function japanCoverFirst(platform: string): boolean {
  return (
    platform.startsWith("Nintendo ") ||
    platform.startsWith("Super Nintendo") ||
    JAPAN_COVER_PLATFORMS.includes(platform)
  );
}

// 国行、港版、台版之外的地区的先后，见下面两张单子。
// null 表示没标地区的封面，排在它出现的那一格。
const OTHER_REGIONS: readonly (string | null)[] = [
  "North America",
  "United States",
  "Canada",
  "World",
  // 没标地区的多半是这个条目最初传上去的那张，比后面那些单一国家的封面通用
  null,
  "Japan",
  "United Kingdom",
  "Australia",
  "Oceania",
  "Europe",
  "Korea",
  "Germany",
  "France",
  "Spain",
  "Italy",
  "The Netherlands",
  "Brazil",
  "Russia",
  "South America",
  "Sweden",
  "Norway",
  "Finland",
  "Greece",
];

const HOME_REGIONS: readonly string[] = ["China", "Hong Kong", "Taiwan"];

// 日版在前：任天堂的机器、PSP/PSV、PS1/PS2、土星、DC。日本从后面的单子里挪到最前面
const JAPAN_FIRST_ORDER: readonly (string | null)[] = [
  ...HOME_REGIONS,
  "Japan",
  "Asia",
  ...OTHER_REGIONS.filter((region) => region !== "Japan"),
];
// 欧美在前：电脑、Xbox、PS3/PS4/PS5、MD 这些。港版（亚版）在欧美前面，日本在没标地区的后面
const WESTERN_FIRST_ORDER: readonly (string | null)[] = [
  ...HOME_REGIONS,
  "Asia",
  ...OTHER_REGIONS,
];

/** 按一张单子查先后的函数：没列在单子里的排在最后。 */
function ranksOf(order: readonly (string | null)[]): (region: string | null) => number {
  const ranks = new Map<string | null, number>(order.map((region, index) => [region, index]));
  return (region) => ranks.get(region) ?? order.length;
}

const japanFirstRank = ranksOf(JAPAN_FIRST_ORDER);
const westernFirstRank = ranksOf(WESTERN_FIRST_ORDER);

/** 封面上标的地区在这个平台上排第几，小的在前。 */
const regionRank = (region: string | null, platform: string): number =>
  (japanCoverFirst(platform) ? japanFirstRank : westernFirstRank)(region);

const coverUrl = (cover: LaunchBoxCover | null): string | null =>
  cover ? (cover.url ?? (cover.fileName ? `${IMAGE_URL}/${cover.fileName}` : null)) : null;

// 按字符的编码比先后，在哪台机器上、什么语言环境下排出来都一样
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 某个名字在表里的取值。表里没有的原样交回，当成自己填的。 */
function lookup(table: Record<string, string>, name: string): string {
  return Object.hasOwn(table, name) ? table[name] : name;
}

/**
 * 一个条目只用一张封面：有图的里面按地区的先后挑，先后看它所在的平台（见上面的两张单子）。
 * 同一个地区有好几张时取地址排在最前面的那张，不看它们在文件里的先后：
 * LaunchBox 每天导出的整包里，同一个条目的封面先后会变，按先后取的话今天选中这张、明天选中那张，
 * 同步就天天都有一批“换了图”的封面要重下，界面上也在几张之间跳来跳去。
 * 一张都没有时是 null，这个平台照样有一个版本，只是没有封面。
 */
function pickCover(entry: LaunchBoxEntry): LaunchBoxCover | null {
  const usable = entry.covers.filter((cover) => cover.fileName || cover.url);
  return (
    usable.sort(
      (a, b) =>
        regionRank(a.region, entry.platform) - regionRank(b.region, entry.platform) ||
        byText(coverUrl(a) ?? "", coverUrl(b) ?? ""),
    )[0] ?? null
  );
}

/** 这个条目挑中的那张封面的地址，一张都没有时是 null。 */
export function entryCoverUrl(entry: LaunchBoxEntry): string | null {
  return coverUrl(pickCover(entry));
}

// ---------- 归成作品和版本 ----------

// 标题的“长相”在 title-keys.ts 里；这里再导出一次，导入脚本原来就是从这儿拿的
export { titleKey } from "./title-keys.ts";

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
 * 电脑平台：这些上的条目分不出是零售的盒装还是数字版，形态不替它选，留给录入的人（见 editionAttributes）。
 * LaunchBox 的 Platforms.xml 里类别是 Computers 的平台都算，见 scripts/lib/launchbox.mts 的 catalogEditions；
 * 没有 Platforms.xml 时（读 JSON、读单个的 XML）按这个名字认。
 */
export const COMPUTER_PLATFORMS: readonly string[] = ["Windows", "Apple Mac OS"];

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
