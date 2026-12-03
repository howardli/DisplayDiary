// catalog:games 和 catalog:sync 共用的：读 LaunchBox 的数据文件，把整理好的版本和目录比一遍，把要写的写进去。
// 哪些算变了在 src/lib/catalog/launchbox-sync.ts，写一条在 src/lib/catalog/store.ts 的 importEdition，这里只是把它们串起来。
// 读的是本地的压缩包（launchbox/Metadata.zip），不解压；去服务器上拿新的那一份在 scripts/catalog-sync.mts。
import { randomInt } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import {
  METADATA_URL,
  SOURCE,
  groupByTitle,
  parseMetadata,
  parsePlatforms,
  titleKey,
  toEditions,
  workIds,
  type LaunchBoxEntry,
  type LaunchBoxGame,
} from "../../src/lib/catalog/launchbox.ts";
import {
  detailLines,
  inFullScope,
  labelOf,
  planSync,
  resolveWorks,
  summaryLine,
  type SyncPlan,
  type Uncovered,
} from "../../src/lib/catalog/launchbox-sync.ts";
import { aliasesBy, parseAliases, type AliasEntry } from "../../src/lib/catalog/aliases.ts";
import {
  importEdition,
  importedState,
  refreshPopularity,
  removeEmptyWorks,
  removeUncovered,
  repairWorkCovers,
  type CatalogEditionInput,
  type ImportedState,
  type ImportOptions,
  type Removed,
} from "../../src/lib/catalog/store.ts";
import { findZipEntry, readZipEntry, type ZipEntry } from "../../src/lib/zip.ts";
import { BlockedError } from "./douban-page.mts";
import { importWorks, type Db, type Tally } from "./import-works.mts";

// 数据库的原始文件就放在这里：默认读压缩包，以前解压出来的 XML 也认
export const DEFAULT_ZIP = "launchbox/Metadata.zip";
export const DEFAULT_XML = "launchbox/Metadata.xml";
// 压缩包里要读的两个文件：条目在 Metadata.xml，每个平台的类别在 Platforms.xml
const METADATA_XML = "Metadata.xml";
const PLATFORMS_XML = "Platforms.xml";
// 中文名和简称的清单。读默认的数据库文件时顺便读它，所以换了 --file 的测试数据不会沾上真游戏的别名
export const DEFAULT_ALIASES = "scripts/data/game-aliases.txt";
// 没下到封面的条目记在这里，和压缩包放在一起。也是只在读默认的数据库文件时用，各份数据的编号不通用
export const DEFAULT_UNCOVERED = "launchbox/uncovered.json";

// 被图片服务器拦了、又接着下时，歇这么久
export const BLOCKED_WAIT_MS = 2 * 60 * 60 * 1000;

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// ---------- 读文件 ----------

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
export async function readGames(path: string): Promise<LaunchBoxEntry[]> {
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
    throw new Error(`找不到 ${path}。到 ${METADATA_URL} 下载，放进 launchbox/ 目录。`);
  }
  return parseLines(createReadStream(path, "utf8"), parseMetadata);
}

/** 每个平台的类别，全量按它挑平台。只有压缩包里带着 Platforms.xml；别的文件里没有，就是空的。 */
export async function readPlatforms(path: string): Promise<Map<string, string>> {
  if (!path.endsWith(".zip") || !(await findZipEntry(path, PLATFORMS_XML))) return new Map();
  return readZipLines(path, PLATFORMS_XML, parsePlatforms);
}

/**
 * 名单文件里的作品名：每行一个。[开头的分组标题、# 开头的注释和空行都不算。
 * 名字大小写、标点不必和库里的一模一样，对得上“长相”就行（见 titleKey）。
 */
export async function readNames(path: string): Promise<string[]> {
  const names = (await readFile(path, "utf8"))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("[") && !line.startsWith("#"));
  if (names.length === 0) throw new Error(`${path} 里一个作品名都没有`);
  return names;
}

/** 压缩包是不是完整、读得出来：目录里得有 Metadata.xml 和 Platforms.xml。不是 zip 的文件（XML、JSON）不用验。 */
export async function isMetadataZip(path: string): Promise<boolean> {
  if (!path.endsWith(".zip")) return true;
  const metadata = await findZipEntry(path, METADATA_XML);
  return metadata !== null && (await findZipEntry(path, PLATFORMS_XML)) !== null;
}

// ---------- 挑条目、整理成版本 ----------

/**
 * 全量要的条目，加上以前导过的：以前导过、现在不在范围内的（按名单导的、别的平台上的）也跟着更新，不删。
 * imported 是目录里已经有的条目编号，categories 是每个平台的类别（见 readPlatforms）。
 */
export function pickFull(
  all: LaunchBoxEntry[],
  imported: ReadonlySet<string>,
  categories: ReadonlyMap<string, string>,
): LaunchBoxEntry[] {
  return all.filter((game) => inFullScope(game, categories) || imported.has(game.databaseId));
}

/** titles 里哪些在数据里找不到。名单、别名清单里写了、数据里却没有的名字，多半是写错了。 */
export function missingTitles(all: LaunchBoxEntry[], titles: readonly string[]): string[] {
  const inData = new Set(all.map((game) => titleKey(game.name)));
  return titles.filter((title) => !inData.has(titleKey(title)));
}

/**
 * 读别名清单（“Grand Theft Auto V = 侠盗猎车手5, GTA5”，一行一个作品）。交回每一行，和按作品名找别名的表。
 * 写错的行直接报错（见 parseAliases），不会悄悄地让整份清单不生效。
 */
export async function readAliases(path: string): Promise<{
  entries: AliasEntry[];
  byTitle: Map<string, readonly string[]>;
}> {
  const entries = parseAliases(await readFile(path, "utf8"));
  return { entries, byTitle: aliasesBy(entries, titleKey) };
}

/** 挑出来的条目按名字归成几个作品（works），其中有别名的是几个（aliased）。 */
export function countWorks(
  picked: LaunchBoxEntry[],
  aliases: ReadonlyMap<string, readonly string[]>,
): { works: number; aliased: number } {
  const titles = [...new Set(picked.map((game) => titleKey(game.name)))];
  return { works: titles.length, aliased: titles.filter((key) => aliases.has(key)).length };
}

/** 以前导过、这次的数据里没有了的条目数。库里的保持原样，只在汇总里报一声。 */
export function goneCount(
  imported: ReadonlySet<string>,
  picked: LaunchBoxEntry[],
): number {
  return imported.size - new Set(picked.map((game) => game.databaseId)).size;
}

// ---------- 没下到封面的版本、没下到封面的条目 ----------

/**
 * 同步开始前：先把以前留下的没有封面的版本删掉（上一回中途停掉的、这条规矩之前导进来的），
 * 再读目录里现在有什么。它们不在记录里（记的是同步完了还没下到的），这一回比对会当成新条目重新导。
 * 预演只数不删。
 */
export async function dropUncoveredBefore(db: Db, dryRun: boolean): Promise<void> {
  await dropUncovered(db, "before", dryRun, false);
}

/**
 * 同步结束后：这次没下到封面的不留到下次。删掉的不算“没做完的”，从汇总里出错和没有封面的数目里减掉，
 * 省得来源上有毛病的那几张图天天报错。交回删了多少、是哪些条目（keys），调用方把它们记下来，隔几天再试。
 * noted 说的是调用方记不记，只影响怎么说。
 */
export async function dropUncoveredAfter(run: SyncRun, noted: boolean): Promise<Removed> {
  const removed = await dropUncovered(run.db, "after", false, noted);
  if (run.tally) {
    run.tally.failed = Math.max(0, run.tally.failed - removed.editions);
    run.tally.noCover = Math.max(0, run.tally.noCover - removed.editions);
  }
  return removed;
}

/**
 * 目录里不留没有封面的版本（见 store.ts 的 removeUncovered）：全量的范围是“有封面的条目”，
 * 可来源上的图有时拿不到，光看数据里列没列封面不够。
 */
async function dropUncovered(
  db: Db,
  stage: "before" | "after",
  dryRun: boolean,
  noted: boolean,
): Promise<Removed> {
  const removed = await removeUncovered(db, SOURCE, { dryRun });
  // 排头那个版本删掉之后，作品的封面从剩下的版本里重新取。开始前那一次不用管，接下来的比对会把它算成要补的封面
  const repaired = stage === "after" && !dryRun ? await repairWorkCovers(db, SOURCE) : 0;
  if (removed.editions > 0 || removed.kept > 0) {
    const works = removed.works > 0 ? `，其中 ${removed.works} 个作品一个版本都不剩，一并删掉` : "";
    const kept = removed.kept > 0 ? `；${removed.kept} 个有藏品的版本指着，留着` : "";
    const verb = stage === "before" ? (dryRun ? "会先删掉" : "先删掉") : "这次没下到封面的，删掉";
    console.log(`目录里不留没有封面的版本：${verb} ${removed.editions} 个${works}${kept}。`);
    if (stage === "after" && noted && removed.editions > 0) {
      console.log(`记在 ${DEFAULT_UNCOVERED} 里，下回先不导它们：来源换了图、或者隔些日子再试。`);
    }
  }
  if (repaired > 0) console.log(`给 ${repaired} 个作品从剩下的版本里重新取了封面。`);
  return removed;
}

/** 读出没下到封面的记录，按条目编号找。文件没有、或者读不出来，就当没记过：顶多把那些图再试一遍。 */
export async function readUncovered(path: string): Promise<Map<string, Uncovered>> {
  let rows: unknown;
  try {
    rows = JSON.parse(await readFile(path, "utf8"));
  } catch {
    return new Map();
  }
  const records = new Map<string, Uncovered>();
  if (typeof rows !== "object" || rows === null) return records;
  for (const [id, value] of Object.entries(rows)) {
    const row = value as Partial<Uncovered> | null;
    if (
      typeof row?.at === "string" &&
      Number.isFinite(Date.parse(row.at)) &&
      typeof row.failures === "number" &&
      row.failures > 0
    ) {
      records.set(id, {
        at: row.at,
        failures: Math.floor(row.failures),
        cover: typeof row.cover === "string" ? row.cover : null,
      });
    }
  }
  return records;
}

/** 记下来。先写到旁边的临时文件再改名，写到一半断了也不会留下半截。条目按编号排好，内容没变时文件也不变。 */
export async function writeUncovered(
  path: string,
  records: ReadonlyMap<string, Uncovered>,
): Promise<void> {
  const sorted = Object.fromEntries(
    [...records].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  await writeFile(`${path}.tmp`, `${JSON.stringify(sorted, null, 2)}\n`);
  await rename(`${path}.tmp`, path);
}

/**
 * 挑出来的条目整理成要写进目录的版本，照作品的先后（热门的在前），同一个作品的排在一起。
 * 每个作品用目录里的哪一个见 launchbox-sync.ts 的 resolveWorks：编号在整份数据库里定（all），
 * 目录里已经有这个作品的沿用；来源改了条目的名字时，这一组的版本都归到该在的那个作品下，比对会把要挪的挑出来。
 * aliases 是中文名和简称，按作品名找；清单里没有它的就是空的。
 */
export function catalogEditions(
  picked: LaunchBoxEntry[],
  all: LaunchBoxEntry[],
  known: ImportedState,
  aliases: ReadonlyMap<string, readonly string[]>,
): CatalogEditionInput[] {
  const groups = groupByTitle(picked);
  const works = resolveWorks(groups, known, workIds(all));
  return groups.flatMap((group) => {
    const key = titleKey(group[0].name);
    return toEditions(
      group,
      works.get(key) ?? group[0].databaseId,
      // 同一个作品的条目名字一样，按排头的那个找别名就行
      aliases.get(key) ?? [],
    );
  });
}

// ---------- 比对、写入 ----------

/** 这一次同步：要写的版本、怎么写，和已经写了多少。 */
export interface SyncRun {
  db: Db;
  // 这次要看的全部版本，同一个作品的排在一起（热门的在前），第一个版本上带着作品。见 catalogEditions
  editions: CatalogEditionInput[];
  // 目录里现在存着的，比对用（见 store.ts 的 importedState）
  known: ImportedState;
  // 以前导过、新数据里没有了的条目数，只在汇总里报一声
  gone: number;
  // 只写资料，不下载封面
  skipCover: boolean;
  // 只报比对的结果，什么都不写
  dryRun: boolean;
  // 本次最多新导入多少个版本，0 是不限
  limit: number;
  // 被图片服务器拦了之后歇一会儿接着下；false 是马上停下来
  keepGoing: boolean;
  // 最多歇几回，超了还是被拦就停。不给就一直歇到下完
  maxWaits?: number;
  // 正式运行时也把差距列出来（预演本来就列）。没人守着的定时任务要靠日志知道改了什么
  listChanges?: boolean;
  // 已经写了多少。没写（预演，或者什么都不用写）时一直是 undefined；
  // 被拦下来、没写完时它记着写到哪儿了，调用方在最后报出来
  tally: Tally | undefined;
}

const addTally = (a: Tally, b: Tally): Tally => ({
  created: a.created + b.created,
  updated: a.updated + b.updated,
  unchanged: a.unchanged + b.unchanged,
  noCover: a.noCover + b.noCover,
  failed: a.failed + b.failed,
});

/**
 * 和目录里已有的比一遍，把要写的写了，交回比对的结果（见 planSync）。
 * 新建的、资料变了的、封面缺着或换了图的才写，没变的一个都不碰；只变了评分的作品不算变了，只把热度刷一遍。
 * 来源把条目改了名字的，版本挪到该在的作品下，腾空的作品删掉。
 * 什么都不用写时就什么都不写，目录原样不动。
 * 被图片服务器拦了、又不接着下（或者歇够了 maxWaits 回还是被拦）时抛出 BlockedError，调用方告诉使用者该怎么办。
 */
export async function applySync(run: SyncRun): Promise<SyncPlan> {
  const { db, editions, known, skipCover, dryRun, limit } = run;
  // 和库里比一遍，没变的不碰
  let current = planSync(editions, known, { skipCover });
  console.log(
    `比对完了${dryRun ? "（预演，什么都不写）" : ""}：${summaryLine(current, run.gone)}。`,
  );
  if (dryRun || run.listChanges) {
    for (const line of detailLines(current)) console.log(line);
  }
  if (dryRun) return current;

  const options: ImportOptions = { skipCover };
  const behavior = {
    // 封面在 Cloudflare 的缓存上，不用像豆瓣那样放得很慢。以前歇 0.5 到 1.5 秒，每小时两千三四百张；
    // 现在歇 0.2 到 0.5 秒，网速好的时候每小时四千张左右。真被拦了有 keepGoing 兜底：歇两个小时再接着下
    pauseBetweenCovers: () => sleep(randomInt(200, 500)),
    missingCoverNote: "（LaunchBox 上没有封面）",
    labelOf,
  };
  run.tally = { created: 0, updated: 0, unchanged: 0, noCover: 0, failed: 0 };
  for (let round = 1; ; round++) {
    // limit 数的是这次新导入的，被拦之后接着下时也接着数
    const left = limit ? Math.max(0, limit - run.tally.created) : 0;
    if (current.todo.length === 0 || (limit && left === 0)) break;
    try {
      run.tally = addTally(
        run.tally,
        await importWorks(
          db,
          current.todo,
          (edition) => edition,
          importEdition,
          options,
          limit ? left : 0,
          behavior,
        ),
      );
      break;
    } catch (error) {
      if (!(error instanceof BlockedError) || !run.keepGoing) throw error;
      if (round > (run.maxWaits ?? Infinity)) throw error;
      console.error(`\n${error.message}`);
      console.error(`歇两个小时再接着下（这是第 ${round} 次被拦）…`);
      await sleep(BLOCKED_WAIT_MS);
      // 重新比一遍：上一轮下到一半的封面已经在库里了，这一轮不会再要
      current = planSync(editions, await importedState(db, SOURCE), { skipCover });
    }
  }
  run.tally.unchanged += current.kept;
  // 版本挪到了别的作品下、一个版本都不剩的作品删掉（见 resolveWorks）
  const emptied = await removeEmptyWorks(db, SOURCE);
  if (emptied > 0) console.log(`删掉 ${emptied} 个一个版本都不剩的作品。`);
  // 只变了热度的作品不算变了，只把热度刷一遍
  await refreshPopularity(db, SOURCE, current.ratings);
  return current;
}
