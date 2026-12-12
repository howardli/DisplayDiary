// catalog:games 和 catalog:sync 共用的：读 LaunchBox 的数据文件，把整理好的版本和目录比一遍，把要写的写进去。
// 哪些算变了在 src/lib/catalog/launchbox/sync.ts，写一条在 src/lib/catalog/store/editions.ts 的 importEdition，这里只是把它们串起来。
// 读的是本地的压缩包（launchbox/Metadata.zip），不解压；去服务器上拿新的那一份在 scripts/catalog-sync.mts。
import { randomInt } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import type { Database } from "../../src/db/types.ts";
import { parseTitleList } from "../../src/lib/catalog/aliases.ts";
import {
  METADATA_URL,
  SOURCE,
  parseMetadata,
  parsePlatforms,
  type LaunchBoxEntry,
  type LaunchBoxGame,
} from "../../src/lib/catalog/launchbox/metadata.ts";
import {
  COMPUTER_CATEGORY,
  detailLines,
  inFullScope,
  labelOf,
  planSync,
  resolveWorks,
  summaryLine,
  type SyncPlan,
} from "../../src/lib/catalog/launchbox/sync.ts";
import { findZipEntry, readZipEntry, type ZipEntry } from "../../src/lib/catalog/zip.ts";
import { BlockedError } from "../../src/lib/catalog/douban/block.ts";
import { COOLDOWN_HOURS, COOLDOWN_MS } from "../../src/lib/catalog/douban/throttle.ts";
import { sleep, writeJsonAtomic } from "./cli.mts";
import { importWorks, type Tally } from "./import-works.mts";
import { titleKey } from "../../src/lib/works/title-keys.ts";
import { importEdition, type CatalogEditionInput } from "../../src/lib/catalog/store/editions.ts";
import {
  importedState,
  refreshPopularity,
  removeEmptyWorks,
  type ImportedState,
} from "../../src/lib/catalog/store/state.ts";
import type { ImportOptions } from "../../src/lib/catalog/store/types.ts";
import { COMPUTER_PLATFORMS } from "../../src/lib/catalog/launchbox/platforms.ts";
import { groupByTitle, toEditions, workIds } from "../../src/lib/catalog/launchbox/editions.ts";
import { rememberUncovered, type Uncovered } from "../../src/lib/catalog/launchbox/sync-state.ts";

// 数据库的原始文件就放在这里：默认读压缩包，以前解压出来的 XML 也认
export const DEFAULT_ZIP = "launchbox/Metadata.zip";
export const DEFAULT_XML = "launchbox/Metadata.xml";
// 压缩包里要读的两个文件：条目在 Metadata.xml，每个平台的类别在 Platforms.xml
const METADATA_XML = "Metadata.xml";
const PLATFORMS_XML = "Platforms.xml";
// 没下到封面的条目记在这里，和压缩包放在一起。也是只在读默认的数据库文件时用，各份数据的编号不通用
export const DEFAULT_UNCOVERED = "launchbox/uncovered.json";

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
 * 名单文件里的作品名：每行一个。[ 开头的分组标题、# 开头的注释和空行都不算，转义写法与 aliases.ts 共用。
 * 名字大小写、标点不必和库里的一模一样，对得上“长相”就行（见 titleKey）。
 */
export async function readNames(path: string): Promise<string[]> {
  const names = parseTitleList(await readFile(path, "utf8"));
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

/** 挑出来的条目按名字归成几个作品（works）。 */
export function countWorks(picked: LaunchBoxEntry[]): number {
  return new Set(picked.map((game) => titleKey(game.name))).size;
}

/** 以前导过、这次的数据里没有了的条目数。库里的保持原样，只在汇总里报一声。 */
export function goneCount(
  imported: ReadonlySet<string>,
  picked: LaunchBoxEntry[],
): number {
  return imported.size - new Set(picked.map((game) => game.databaseId)).size;
}

// ---------- 没下到封面的条目 ----------

/**
 * 没下到封面的版本留在目录里（界面上显示无图），不删。记在 launchbox/uncovered.json 里的是“隔几天再试它的封面”：
 * 不记的话，来源上那几张坏图每天都要重新下一遍。
 * 读出记录，按条目编号找。文件没有、或者读不出来，就当没记过：顶多把那些图再试一遍。
 */
async function readUncovered(path: string): Promise<Map<string, Uncovered>> {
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
async function writeUncovered(
  path: string,
  records: ReadonlyMap<string, Uncovered>,
): Promise<void> {
  const sorted = Object.fromEntries(
    [...records].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  await writeJsonAtomic(path, sorted);
}

/**
 * 挑出来的条目整理成要写进目录的版本，照作品的先后（热门的在前），同一个作品的排在一起。
 * 每个作品用目录里的哪一个见 launchbox/sync.ts 的 resolveWorks：编号在整份数据库里定（all），
 * 目录里已经有这个作品的沿用；来源改了条目的名字时，这一组的版本都归到该在的那个作品下，比对会把要挪的挑出来。
 * categories 是 Platforms.xml 里每个平台的类别：电脑上的条目不写形态（见 launchbox/platforms.ts 的 COMPUTER_PLATFORMS）。
 */
export function catalogEditions(
  picked: LaunchBoxEntry[],
  all: LaunchBoxEntry[],
  known: ImportedState,
  categories: ReadonlyMap<string, string>,
): CatalogEditionInput[] {
  const groups = groupByTitle(picked);
  const works = resolveWorks(groups, known, workIds(all));
  const computers = new Set([
    ...COMPUTER_PLATFORMS,
    ...[...categories].filter(([, category]) => category === COMPUTER_CATEGORY).map(([platform]) => platform),
  ]);
  return groups.flatMap((group) =>
    toEditions(group, works.get(titleKey(group[0].name)) ?? group[0].databaseId, computers),
  );
}

// ---------- 比对、写入 ----------

/** 这一次同步的输入参数（只读，不含可变输出）。 */
export interface SyncRun {
  db: Database;
  // 这次要看的全部版本，同一个作品的排在一起（热门的在前），第一个版本上带着作品。见 catalogEditions
  editions: CatalogEditionInput[];
  // 目录里现在存着的，比对用（见 store/state.ts 的 importedState）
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
  // 没下到封面的记录记在这个文件里（见 readUncovered），比对和同步完了记一笔都用它。
  // 不给就是不记：挑着导是当场要看结果的，换了 --file 的测试数据和真数据的编号不通用
  uncoveredPath: string | null;
  // 每完成一轮写入时回调最新汇总，方便调用方在中途被拦抛出异常时仍能报出已写进度
  onProgress?: (tally: Tally) => void;
}

export interface SyncOutcome {
  plan: SyncPlan;
  // 没写（预演）时是 undefined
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
 * 和目录里已有的比一遍，把要写的写了，交回比对结果和写入汇总。
 * 新建的、资料变了的、封面缺着或换了图的才写，没变的一个都不碰；只变了评分的作品不算变了，只把热度刷一遍。
 * 入了库的不删：没下到封面的版本留在目录里，记进 uncoveredPath，隔几天再试它的封面（见 readUncovered）。
 * 来源把条目改了名字的，版本挪到该在的作品下，腾空的作品删掉（它的中文名挪版本时已经带过去了）。
 * 什么都不用写时就什么都不写，目录原样不动。
 * 被图片服务器拦了、又不接着下（或者歇够了 maxWaits 回还是被拦）时抛出 BlockedError，调用方告诉使用者该怎么办。
 */
export async function applySync(run: SyncRun): Promise<SyncOutcome> {
  const { db, editions, known, skipCover, dryRun, limit } = run;
  // 上回没下到封面的记录。只写资料时不看封面，也就不用它
  const uncovered =
    run.uncoveredPath && !skipCover ? await readUncovered(run.uncoveredPath) : new Map<string, Uncovered>();
  const compare = (state: ImportedState): SyncPlan =>
    planSync(editions, state, { skipCover, uncovered });
  // 和库里比一遍，没变的不碰
  let current = compare(known);
  console.log(
    `比对完了${dryRun ? "（预演，什么都不写）" : ""}：${summaryLine(current, run.gone)}。`,
  );
  if (dryRun || run.listChanges) {
    for (const line of detailLines(current)) console.log(line);
  }
  if (dryRun) return { plan: current, tally: undefined };

  const coverless: CatalogEditionInput[] = [];
  const options: ImportOptions = { skipCover };
  const behavior = {
    // 封面在 Cloudflare 的缓存上，不用像豆瓣那样放得很慢。以前歇 0.5 到 1.5 秒，每小时两千三四百张；
    // 现在歇 0.2 到 0.5 秒，网速好的时候每小时四千张左右。真被拦了有 keepGoing 兜底：歇两个小时再接着下
    pauseBetweenCovers: () => sleep(randomInt(200, 500)),
    missingCoverNote: "（LaunchBox 上没有封面）",
    labelOf,
    // 去找过封面、还是没下到的：同步完了记一笔，隔几天再试
    onCoverless: (edition: CatalogEditionInput) => {
      coverless.push(edition);
    },
  };
  let tally: Tally = { created: 0, updated: 0, unchanged: 0, noCover: 0, failed: 0 };
  run.onProgress?.(tally);
  try {
    for (let round = 1; ; round++) {
      // limit 数的是这次新导入的，被拦之后接着下时也接着数
      const left = limit ? Math.max(0, limit - tally.created) : 0;
      if (current.todo.length === 0 || (limit && left === 0)) break;
      try {
        tally = addTally(
          tally,
          await importWorks(
            db,
            current.todo,
            importEdition,
            options,
            limit ? left : 0,
            behavior,
          ),
        );
        run.onProgress?.(tally);
        break;
      } catch (error) {
        if (!(error instanceof BlockedError) || !run.keepGoing) throw error;
        if (round > (run.maxWaits ?? Infinity)) throw error;
        console.error(`\n${error.message}`);
        console.error(`歇 ${COOLDOWN_HOURS} 个小时再接着下（这是第 ${round} 次被拦）…`);
        await sleep(COOLDOWN_MS);
        // 重新比一遍：上一轮下到一半的封面已经在库里了，这一轮不会再要
        current = compare(await importedState(db, SOURCE));
      }
    }
  } finally {
    // 即使中途因被图片服务器拦截而中止，也把本轮已经记下来的无封面退避状态落盘，免得下次继续反复撞坏图
    if (run.uncoveredPath && !skipCover) {
      const next = rememberUncovered(uncovered, current.waiting, coverless);
      if (coverless.length > 0 || next.size !== uncovered.size) {
        await writeUncovered(run.uncoveredPath, next);
      }
    }
  }
  tally.unchanged += current.kept;
  run.onProgress?.(tally);
  // 版本挪到了别的作品下、一个版本都不剩的作品删掉（见 resolveWorks）
  const emptied = await removeEmptyWorks(db, SOURCE);
  if (emptied > 0) {
    console.log(`删掉 ${emptied} 个一个版本都不剩的作品。来源改了名字，版本和中文名都挪到了新名字的作品下。`);
  }
  // 只变了热度的作品不算变了，只把热度刷一遍
  await refreshPopularity(db, SOURCE, current.ratings);
  return { plan: current, tally };
}
