// 把 LaunchBox 游戏数据库里的游戏导进公共目录，录入时可以直接引用。
// 数据来自 https://gamesdb.launchbox-app.com/Metadata.zip：下载后放进 launchbox/ 目录就行，脚本直接读压缩包。
// LaunchBox 里一个条目是“一个平台上的一个游戏”，所以一个平台是一个版本（Switch、PS5……）；
// 条目名下各个地区的封面只取一张，挑离自己近的地区的。同名的条目归到同一个作品下。
// 平台、发行日期都带着，形态记实体；数字版是在作品下自己新增版本。
//
// 用法：
//   导哪些要说清楚，下面三个至少给一个：
//   npm run catalog:games -- --platform "Nintendo Switch,Sony Playstation 5"   只要这些平台上的
//   npm run catalog:games -- --search "witcher"             名字里带这个关键词的
//   npm run catalog:games -- --top 3000                     评分数最多的前 3000 个条目
//   npm run catalog:games -- --names scripts/data/classic-games.txt   名单上的作品，每个作品在所有平台上的条目都要
//
//   换了新的 Metadata.zip 之后，更新已经导进来的游戏（不导新的游戏）：
//   npm run catalog:games -- --refresh                      资料或封面变了才更新，没变的一点不动
//
// 都可以加 --limit 50（本次最多新导入多少个版本）和 --no-covers（只写资料，不下载封面）。
// 挑着导的时候还可以加 --min-ratings 50（评分数至少这么多）和 --types Released,Unlicensed（要哪些类型，默认只要正式发行的）。
// --covered-only 只要有封面的：没封面的条目不导，目录里只留下有封面的版本。
// --file 可以换成别的文件：.zip、.xml，或者准备好的 .json。
//
// 评分数是 LaunchBox 的社区给这个条目打分的人数，多的就是热门的。
// 弹球（Pinball）平台上借了游戏名字的条目不是那个游戏，不导。
// 平台的全名可以在 https://gamesdb.launchbox-app.com/ 上查到。
//
// 中文名和简称 LaunchBox 里没有，记在 scripts/data/game-aliases.txt 里，一个作品一行
// （“Grand Theft Auto V = 侠盗猎车手5, GTA5”），导进去就是作品的别名：录入时按中文名、简称也找得到，界面上显示在标题下面。
// 读默认的 Metadata.zip 时会顺便读这份清单，导入和 --refresh 都一样；换了 --file 就用 --aliases 指定一份。
//
// 可以重复运行：导过的，资料和库里的一模一样就不动，变了才更新；封面换了图才重新下载。
import { randomInt } from "node:crypto";
import { existsSync, createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import {
  METADATA_URL,
  SOURCE,
  groupByTitle,
  parseMetadata,
  popularFirst,
  titleKey,
  toEditions,
  workIds,
  type LaunchBoxEntry,
  type LaunchBoxGame,
} from "../src/lib/catalog/launchbox.ts";
import { aliasesBy, parseAliases } from "../src/lib/catalog/aliases.ts";
import { attrLabel, BUILT_IN } from "../src/lib/templates/registry.ts";
import {
  importEdition,
  importedEntries,
  type CatalogEditionInput,
  type ImportOptions,
} from "../src/lib/catalog/store.ts";
import { findZipEntry, readZipEntry, type ZipEntry } from "../src/lib/zip.ts";
import { openDb, option } from "./lib/cli.mts";
import { BlockedError, reportBlocked } from "./lib/douban-page.mts";
import { importWorks, tallyLine, type Tally } from "./lib/import-works.mts";

const USAGE =
  "用法：npm run catalog:games -- (--platform <平台,平台> | --search <关键词> | --top <条数> | --names <名单> | --refresh)\n" +
  "     [--min-ratings <评分数>] [--types Released,Unlicensed] [--file <文件>] [--aliases <别名清单>] [--limit <条数>] [--no-covers] [--covered-only]";

// 数据库的原始文件就放在这里：默认读压缩包，以前解压出来的 XML 也认
const DEFAULT_ZIP = "launchbox/Metadata.zip";
const DEFAULT_XML = "launchbox/Metadata.xml";
// 压缩包里要读的就是这一个文件
const METADATA_XML = "Metadata.xml";
// 中文名和简称的清单。读默认的数据库文件时顺便读它，所以换了 --file 的测试数据不会沾上真游戏的别名
const DEFAULT_ALIASES = "scripts/data/game-aliases.txt";

// 弹球桌上借了游戏名字的条目（Zen Studios 的那些）不是那个游戏
const SKIPPED_PLATFORMS: readonly string[] = ["Pinball"];

// JSON 里的一行相当于解析好的一个条目。这是除了编号、名字和平台，其余都不知道的一条
const emptyGame: LaunchBoxGame = {
  databaseId: "",
  name: "",
  platform: "",
  releaseType: "Released",
  releaseDate: null,
  releaseYear: null,
  developer: null,
  publisher: null,
  genres: null,
  esrb: null,
  maxPlayers: null,
  cooperative: null,
  rating: null,
  ratingCount: 0,
  overview: null,
  videoUrl: null,
  wikipediaUrl: null,
  steamAppId: null,
};

const list = (value: string | undefined) =>
  value
    ?.split(/[，,]/)
    .map((item) => item.trim())
    .filter(Boolean);

const refresh = process.argv.includes("--refresh");
const coveredOnly = process.argv.includes("--covered-only");
const namesPath = option("--names");
const choosing = ["--platform", "--search", "--top", "--names"].filter(
  (flag) => option(flag) !== undefined,
);
const file = option("--file") ?? (existsSync(DEFAULT_ZIP) ? DEFAULT_ZIP : DEFAULT_XML);
// 别名清单：给了 --aliases 就用它；没给、读的又是默认的数据库文件时，有默认的清单就顺便读
const aliasPath =
  option("--aliases") ?? (option("--file") || !existsSync(DEFAULT_ALIASES) ? null : DEFAULT_ALIASES);
if (aliasPath && !existsSync(aliasPath)) {
  console.error(`找不到别名清单 ${aliasPath}。\n${USAGE}`);
  process.exit(1);
}
const top = Number(option("--top") ?? "0");
const minRatings = Number(option("--min-ratings") ?? "0");
const limit = Number(option("--limit") ?? "0");
const platforms = list(option("--platform"))?.map((platform) => platform.toLowerCase());
// 没填类型的条目当它是正式发行的
const types = list(option("--types")) ?? ["Released"];
const search = option("--search")?.trim().toLowerCase();
const skipCover = process.argv.includes("--no-covers");
if (
  [top, minRatings, limit].some((count) => Number.isNaN(count) || count < 0) ||
  // 刷新只看已经导进来的，挑平台的那些条件就用不上了
  (refresh && (choosing.length > 0 || option("--min-ratings") || option("--types"))) ||
  // 一个 JSON 文件本身就是一份清单，不用再挑
  (!refresh && choosing.length === 0 && !file.endsWith(".json"))
) {
  console.error(
    refresh
      ? `刷新只看已经导进来的游戏，不要再挑平台、关键词或类型。\n${USAGE}`
      : `要说清楚导哪些游戏（--platform、--search 或 --top），或者用 --refresh 更新已经导进来的。\n${USAGE}`,
  );
  process.exit(1);
}

/** 逐行地读。input 是解压好了的内容。 */
function parseLines(input: Readable) {
  return parseMetadata(createInterface({ input, crlfDelay: Infinity }));
}

/** 读出全部条目。.json 是准备好的 JSON；.zip 读它里面的 Metadata.xml，不解压到磁盘上；其余的当 Metadata.xml。 */
async function readGames(path: string): Promise<LaunchBoxEntry[]> {
  if (path.endsWith(".json")) {
    const rows: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!Array.isArray(rows)) throw new Error(`${path} 里应该是一个数组`);
    return (rows as Partial<LaunchBoxEntry>[]).flatMap((row) => {
      if (!row?.databaseId || !row.name || !row.platform) {
        console.warn("跳过一条：缺少 databaseId、name 或 platform", row);
        return [];
      }
      return [
        {
          ...emptyGame,
          ...row,
          databaseId: String(row.databaseId),
          covers: row.covers ?? [],
        },
      ];
    });
  }
  if (path.endsWith(".zip")) {
    const entry: ZipEntry | null = await findZipEntry(path, METADATA_XML);
    if (!entry) throw new Error(`${path} 里没有 ${METADATA_XML}`);
    const { stream, done } = readZipEntry(path, entry);
    // 包不完整、读不出来时 done 会出错：把它带出来，不然解析会一直等后面的行
    const [games] = await Promise.all([parseLines(stream), done]);
    return games;
  }
  if (!existsSync(path)) {
    throw new Error(`找不到 ${DEFAULT_ZIP}。到 ${METADATA_URL} 下载，放进 launchbox/ 目录。`);
  }
  return parseLines(createReadStream(path, "utf8"));
}

/**
 * 名单文件里的作品名：每行一个。[开头的分组标题、# 开头的注释和空行都不算。
 * 名字大小写、标点不必和库里的一模一样，对得上“长相”就行（见 titleKey）。
 */
async function readNames(path: string): Promise<string[]> {
  const names = (await readFile(path, "utf8"))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("[") && !line.startsWith("#"));
  if (names.length === 0) throw new Error(`${path} 里一个作品名都没有`);
  return names;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** 报进度时怎么称呼一个版本，比如“The Witcher 3: Wild Hunt · Switch”。 */
function labelOf(edition: CatalogEditionInput): string {
  return [
    edition.work.title,
    attrLabel(BUILT_IN.game, "edition", edition.attributes, "platform"),
  ]
    .filter(Boolean)
    .join(" · ");
}

const { db, close } = openDb();
const started = Date.now();
// 被图片服务器拦下来的话这里是空的，最后只报用时
let tally: Tally | undefined;

try {
  console.log(`读取 ${file}…`);
  const all = await readGames(file);
  console.log(`一共 ${all.length} 个条目。`);

  // 刷新：只看导进来的那些条目。按版本的外部编号（“编号:地区”）认，作品沿用原来的编号
  const known = refresh ? await importedEntries(db, SOURCE) : null;
  const imported = new Set(known?.editionIds.map((id) => id.slice(0, id.indexOf(":"))));

  // 名单上要的作品。同一个作品在各个平台上的条目名字一样，所以按名字挑就把所有平台都带上了
  const names = namesPath ? await readNames(namesPath) : null;
  const named = names && new Set(names.map(titleKey));

  // 中文名和简称，按作品名对到这次要导的作品上
  const aliasEntries = aliasPath ? parseAliases(await readFile(aliasPath, "utf8")) : [];
  const aliases = aliasesBy(aliasEntries, titleKey);

  let picked: LaunchBoxEntry[];
  if (!known) {
    const wanted = all.filter(
      (game) =>
        types.includes(game.releaseType ?? "Released") &&
        !SKIPPED_PLATFORMS.includes(game.platform) &&
        game.ratingCount >= minRatings &&
        (!platforms || platforms.includes(game.platform.toLowerCase())) &&
        (!named || named.has(titleKey(game.name))) &&
        (!search || game.name.toLowerCase().includes(search)),
    );
    // 评分数多的就是热门的，排在前面；只要前 top 个，0 表示不限制
    wanted.sort(popularFirst);
    picked = top > 0 ? wanted.slice(0, top) : wanted;
  } else {
    picked = all.filter((game) => imported.has(game.databaseId));
  }

  // 名单、别名清单里写了、数据里却没有的名字，多半是写错了，说出来好改
  if (names || aliasEntries.length > 0) {
    const inData = new Set(all.map((game) => titleKey(game.name)));
    if (names) {
      const missing = names.filter((name) => !inData.has(titleKey(name)));
      if (missing.length > 0)
        console.log(`名单里有 ${missing.length} 个名字在数据里没找到：${missing.join("、")}`);
    }
    const unknown = aliasEntries.filter((entry) => !inData.has(titleKey(entry.title)));
    if (unknown.length > 0)
      console.log(
        `别名清单里有 ${unknown.length} 个作品名在数据里没找到：${unknown.map((entry) => entry.title).join("、")}`,
      );
  }

  // 只要有封面的：没封面的条目整个不要，有封面的条目里没图的那些封面也不算
  if (coveredOnly) {
    const before = picked.length;
    picked = picked.flatMap((game) => {
      const covers = game.covers.filter((cover) => cover.url || cover.fileName);
      return covers.length > 0 ? [{ ...game, covers }] : [];
    });
    if (before > picked.length) console.log(`${before - picked.length} 个条目没有封面，不导。`);
  }

  // 作品的编号在整份数据库里定，和这次选了哪些条目无关
  const ids = workIds(all);
  const groups = groupByTitle(picked);
  const editions = groups.flatMap((group) =>
    toEditions(
      group,
      known?.workOf.get(group[0].databaseId) ??
        ids.get(titleKey(group[0].name)) ??
        group[0].databaseId,
      // 同一个作品的条目名字一样，按排头的那个找别名就行
      aliases.get(titleKey(group[0].name)) ?? [],
    ),
  );
  const aliased = groups.filter((group) => aliases.has(titleKey(group[0].name))).length;
  console.log(
    `${known ? "导过" : "选了"} ${picked.length} 个条目：${groups.length} 个作品、${editions.length} 个版本` +
      (aliasPath ? `，其中 ${aliased} 个作品有别名（${aliasPath}）` : "") +
      "。开始逐个导入…",
  );
  // 新的数据里没有了的条目，库里的保持原样
  const gone = imported.size - new Set(picked.map((game) => game.databaseId)).size;
  if (gone > 0) console.log(`有 ${gone} 个条目在新的数据里没有了，保持原样。`);

  const options: ImportOptions = { skipCover };
  tally = await importWorks(db, editions, (edition) => edition, importEdition, options, limit, {
    // 封面在 Cloudflare 的缓存上，不用像豆瓣那样放得很慢
    pauseBetweenCovers: () => sleep(randomInt(500, 1500)),
    missingCoverNote: "（LaunchBox 上没有封面）",
    labelOf,
  });
} catch (error) {
  // 被图片服务器拦了：已导入的都在库里，过几个小时再运行会补上缺的封面
  if (!(error instanceof BlockedError)) throw error;
  reportBlocked(error);
} finally {
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    tally
      ? `${tallyLine(tally, "个版本", skipCover)}，用时 ${seconds} 秒。`
      : `用时 ${seconds} 秒。`,
  );
  await close();
}
