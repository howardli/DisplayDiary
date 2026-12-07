// LaunchBox 的游戏数据库：https://gamesdb.launchbox-app.com/Metadata.zip 解压出来的 Metadata.xml。
// 一个 <Game> 是“一个平台上的一个游戏”，它名下的封面（<GameImage>）是各个地区的盒装。
// 一个平台算一个版本，封面只取一张，挑离自己近的地区的；同名的条目归到同一个作品下。
// 这里只解析、整理，不发请求也不写库，所以可以拿小段的 XML 和现成的 JSON 来测。
// 平台名单在 launchbox/platforms.ts，封面按地区挑在 launchbox/covers.ts，归成作品和版本在 launchbox/editions.ts。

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
