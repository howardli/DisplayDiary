// 把 LaunchBox 游戏数据库里的游戏导进公共目录，录入时可以直接引用。
// 数据来自 https://gamesdb.launchbox-app.com/Metadata.zip：下载后放进 launchbox/ 目录就行，脚本直接读压缩包。
// LaunchBox 里一个条目是“一个平台上的一个游戏”，所以一个平台是一个版本（Switch、PS5……）；
// 条目名下各个地区的封面只取一张，挑离自己近的地区的。同名的条目归到同一个作品下。
// 平台、发行日期都带着，形态记实体；数字版是在作品下自己新增版本。
//
// 用法：
//   导哪些要说清楚，下面至少给一个：
//   npm run catalog:games -- --full                     全量：主机、掌机和 Windows/Mac 上正式发行、有封面的全部
//   npm run catalog:games -- --platform "Nintendo Switch,Sony Playstation 5"   只要这些平台上的
//   npm run catalog:games -- --search "witcher"             名字里带这个关键词的
//   npm run catalog:games -- --top 3000                     评分数最多的前 3000 个条目
//   npm run catalog:games -- --names scripts/data/classic-games.txt   名单上的作品，每个作品在所有平台上的条目都要
//   npm run catalog:games -- --refresh                      只看已经导进来的，不导新的
//
// LaunchBox 每天换一份整包，没有增量。换了新的 Metadata.zip 之后把当初的命令再运行一遍就是同步：
// 脚本把整包读出来和目录里已有的逐个比，新建的、资料变了的、封面缺着或换了图的才写，没变的一个不碰；
// 评分不参与比对，只把热度刷一遍。全量最省心：范围是定死的，不用记当初是怎么挑的，
// 新包里符合范围、库里没有的就是新增。
//
// 都可以加 --dry-run（只报比对的结果，什么都不写）、--limit 50（本次最多新导入多少个版本）、
// --no-covers（只写资料，不下载封面）。挑着导的时候还可以加 --min-ratings 50（评分数至少这么多）
// 和 --types Released,Unlicensed（要哪些类型，默认只要正式发行的）。
// --covered-only 只要有封面的：没封面的条目不导，目录里只留下有封面的版本。
// --file 可以换成别的文件：.zip、.xml，或者准备好的 .json。
//
// 全量有八万多个版本，封面一张一张地下要一两天。第一次导可以加 --no-covers，资料十几分钟就进去了；
// 之后再运行一次补封面，热门的先下，中途停下再运行会接着下。被图片服务器拦了默认会停，
// 加 --keep-going 就自己歇两个小时再接着下。
//
// 评分数是 LaunchBox 的社区给这个条目打分的人数，多的就是热门的。
// 弹球（Pinball）平台上借了游戏名字的条目不是那个游戏，不导。
// 平台的全名可以在 https://gamesdb.launchbox-app.com/ 上查到。
//
// 中文名和简称 LaunchBox 里没有，记在 scripts/data/game-aliases.txt 里，一个作品一行
// （“Grand Theft Auto V = 侠盗猎车手5, GTA5”），导进去就是作品的别名：录入时按中文名、简称也找得到，界面上显示在标题下面。
// 读默认的 Metadata.zip 时会顺便读这份清单，导入、全量和 --refresh 都一样；换了 --file 就用 --aliases 指定一份。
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
  parsePlatforms,
  popularFirst,
  titleKey,
  toEditions,
  workIds,
  type LaunchBoxEntry,
  type LaunchBoxGame,
} from "../src/lib/catalog/launchbox.ts";
import {
  detailLines,
  inFullScope,
  labelOf,
  planSync,
  summaryLine,
} from "../src/lib/catalog/launchbox-sync.ts";
import { aliasesBy, parseAliases } from "../src/lib/catalog/aliases.ts";
import {
  importEdition,
  importedState,
  refreshPopularity,
  type ImportOptions,
} from "../src/lib/catalog/store.ts";
import { findZipEntry, readZipEntry, type ZipEntry } from "../src/lib/zip.ts";
import { openDb, option } from "./lib/cli.mts";
import { BlockedError, reportBlocked } from "./lib/douban-page.mts";
import { importWorks, tallyLine, type Tally } from "./lib/import-works.mts";

const USAGE =
  "用法：npm run catalog:games -- (--full | --platform <平台,平台> | --search <关键词> | --top <条数> | --names <名单> | --refresh)\n" +
  "     [--dry-run] [--min-ratings <评分数>] [--types Released,Unlicensed] [--file <文件>] [--aliases <别名清单>]\n" +
  "     [--limit <条数>] [--no-covers] [--keep-going] [--covered-only]";

// 数据库的原始文件就放在这里：默认读压缩包，以前解压出来的 XML 也认
const DEFAULT_ZIP = "launchbox/Metadata.zip";
const DEFAULT_XML = "launchbox/Metadata.xml";
// 压缩包里要读的两个文件：条目在 Metadata.xml，每个平台的类别在 Platforms.xml
const METADATA_XML = "Metadata.xml";
const PLATFORMS_XML = "Platforms.xml";
// 中文名和简称的清单。读默认的数据库文件时顺便读它，所以换了 --file 的测试数据不会沾上真游戏的别名
const DEFAULT_ALIASES = "scripts/data/game-aliases.txt";

// 弹球桌上借了游戏名字的条目（Zen Studios 的那些）不是那个游戏
const SKIPPED_PLATFORMS: readonly string[] = ["Pinball"];

// 被图片服务器拦了、又加了 --keep-going 时，歇这么久再接着下
const BLOCKED_WAIT_MS = 2 * 60 * 60 * 1000;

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

const full = process.argv.includes("--full");
const refresh = process.argv.includes("--refresh");
const dryRun = process.argv.includes("--dry-run");
const keepGoing = process.argv.includes("--keep-going");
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
  // 刷新和全量看哪些条目是定好的，挑平台的那些条件就用不上了
  (refresh && (full || choosing.length > 0 || option("--min-ratings") || option("--types"))) ||
  // 全量本来就是正式发行、有封面的
  (full && (choosing.length > 0 || option("--min-ratings") || option("--types") || coveredOnly))
) {
  console.error(
    full
      ? `全量的范围是定好的，不用再挑平台、关键词或类型，它本来只要正式发行、有封面的。\n${USAGE}`
      : refresh
        ? `刷新只看已经导进来的游戏，不要再挑平台、关键词或类型。\n${USAGE}`
        : `要说清楚导哪些游戏（--full、--platform、--search 或 --top），或者用 --refresh 更新已经导进来的。\n${USAGE}`,
  );
  process.exit(1);
}
// 一个 JSON 文件本身就是一份清单，不用再挑
if (!refresh && !full && choosing.length === 0 && !file.endsWith(".json")) {
  console.error(
    `要说清楚导哪些游戏（--full、--platform、--search 或 --top），或者用 --refresh 更新已经导进来的。\n${USAGE}`,
  );
  process.exit(1);
}

/** 逐行地读。input 是解压好了的内容。 */
function parseLines<T>(
  input: Readable,
  parse: (lines: AsyncIterable<string>) => Promise<T>,
): Promise<T> {
  return parse(createInterface({ input, crlfDelay: Infinity }));
}

/** 读压缩包里的一个文件，一行一行地交给 parse，不解压到磁盘上。 */
async function readZipLines<T>(
  path: string,
  name: string,
  parse: (lines: AsyncIterable<string>) => Promise<T>,
): Promise<T> {
  const entry: ZipEntry | null = await findZipEntry(path, name);
  if (!entry) throw new Error(`${path} 里没有 ${name}`);
  const { stream, done } = readZipEntry(path, entry);
  // 包不完整、读不出来时 done 会出错：把它带出来，不然解析会一直等后面的行
  const [parsed] = await Promise.all([parseLines(stream, parse), done]);
  return parsed;
}

/** 读出全部条目。.json 是准备好的 JSON；.zip 读它里面的 Metadata.xml；其余的当 Metadata.xml。 */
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
  if (path.endsWith(".zip")) return readZipLines(path, METADATA_XML, parseMetadata);
  if (!existsSync(path)) {
    throw new Error(`找不到 ${DEFAULT_ZIP}。到 ${METADATA_URL} 下载，放进 launchbox/ 目录。`);
  }
  return parseLines(createReadStream(path, "utf8"), parseMetadata);
}

/** 每个平台的类别，全量按它挑平台。只有压缩包里带着 Platforms.xml；别的文件里没有，就是空的。 */
async function readPlatforms(path: string): Promise<Map<string, string>> {
  if (!path.endsWith(".zip") || !(await findZipEntry(path, PLATFORMS_XML))) return new Map();
  return readZipLines(path, PLATFORMS_XML, parsePlatforms);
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

const addTally = (a: Tally, b: Tally): Tally => ({
  created: a.created + b.created,
  updated: a.updated + b.updated,
  unchanged: a.unchanged + b.unchanged,
  noCover: a.noCover + b.noCover,
  failed: a.failed + b.failed,
});

const { db, close } = openDb();
const started = Date.now();
// 预演、或者还没开始写就被拦下来的话这里是空的，最后只报用时
let tally: Tally | undefined;

try {
  console.log(`读取 ${file}…`);
  const all = await readGames(file);
  const categories = await readPlatforms(file);
  console.log(`一共 ${all.length} 个条目。`);

  // 目录里已经有的。全量和刷新靠它认出导过的条目，比对也用它
  const known = await importedState(db, SOURCE);
  const imported = new Set(known.editionIds.map((id) => id.slice(0, id.indexOf(":"))));

  // 名单上要的作品。同一个作品在各个平台上的条目名字一样，所以按名字挑就把所有平台都带上了
  const names = namesPath ? await readNames(namesPath) : null;
  const named = names && new Set(names.map(titleKey));

  // 中文名和简称，按作品名对到这次要导的作品上
  const aliasEntries = aliasPath ? parseAliases(await readFile(aliasPath, "utf8")) : [];
  const aliases = aliasesBy(aliasEntries, titleKey);

  let picked: LaunchBoxEntry[];
  if (full) {
    if (categories.size === 0) {
      console.log("这份文件里没有 Platforms.xml，全量只按平台名认 Windows 和 Mac。");
    }
    // 范围内的，加上以前导过的：以前导过、现在不在范围内的（按名单导的、别的平台上的）也跟着更新，不删
    picked = all.filter(
      (game) => inFullScope(game, categories) || imported.has(game.databaseId),
    );
  } else if (refresh) {
    picked = all.filter((game) => imported.has(game.databaseId));
  } else {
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
      known.workOf.get(group[0].databaseId) ??
        ids.get(titleKey(group[0].name)) ??
        group[0].databaseId,
      // 同一个作品的条目名字一样，按排头的那个找别名就行
      aliases.get(titleKey(group[0].name)) ?? [],
    ),
  );
  const aliased = groups.filter((group) => aliases.has(titleKey(group[0].name))).length;
  console.log(
    `${full ? "全量" : refresh ? "导过" : "选了"} ${picked.length} 个条目：${groups.length} 个作品、${editions.length} 个版本` +
      (aliasPath ? `，其中 ${aliased} 个作品有别名（${aliasPath}）` : "") +
      "。",
  );
  // 以前导过、新数据里没有了的条目，库里的保持原样。挑着导的时候不算：没选中的并不是没有了
  const gone =
    full || refresh ? imported.size - new Set(picked.map((game) => game.databaseId)).size : 0;

  // 和库里比一遍，没变的不碰
  let current = planSync(editions, known, { skipCover });
  console.log(
    `比对完了${dryRun ? "（预演，什么都不写）" : ""}：${summaryLine(current, gone)}。`,
  );
  if (dryRun) {
    for (const line of detailLines(current)) console.log(line);
  } else {
    const options: ImportOptions = { skipCover };
    const behavior = {
      // 封面在 Cloudflare 的缓存上，不用像豆瓣那样放得很慢
      pauseBetweenCovers: () => sleep(randomInt(500, 1500)),
      missingCoverNote: "（LaunchBox 上没有封面）",
      labelOf,
    };
    tally = { created: 0, updated: 0, unchanged: 0, noCover: 0, failed: 0 };
    for (let round = 1; ; round++) {
      // --limit 数的是这次新导入的，被拦之后接着下时也接着数
      const left = limit ? Math.max(0, limit - tally.created) : 0;
      if (current.todo.length === 0 || (limit && left === 0)) break;
      try {
        const result = await importWorks(
          db,
          current.todo,
          (edition) => edition,
          importEdition,
          options,
          limit ? left : 0,
          behavior,
        );
        tally = addTally(tally, result);
        break;
      } catch (error) {
        if (!(error instanceof BlockedError) || !keepGoing) throw error;
        console.error(`\n${error.message}`);
        console.error(`加了 --keep-going：歇两个小时再接着下（这是第 ${round} 次被拦）…`);
        await sleep(BLOCKED_WAIT_MS);
        // 重新比一遍：上一轮下到一半的封面已经在库里了，这一轮不会再要
        current = planSync(editions, await importedState(db, SOURCE), { skipCover });
      }
    }
    tally.unchanged += current.kept;
    // 只变了热度的作品不算变了，只把热度刷一遍
    await refreshPopularity(db, SOURCE, current.ratings);
  }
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
