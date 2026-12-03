// 每天跑一次的同步：把最新的 LaunchBox 游戏数据库对到公共目录里。不用人管，也不用大模型，就是一段脚本。
//
// 每次运行做三件事：
//   1. 拿最新的数据。去服务器上看一眼 Metadata.zip 换了没有：看响应头里的 ETag、Last-Modified 和大小，
//      不用把 100 多 MB 下下来比。换了就下新的，下完了先验过是完整的压缩包再换掉旧的；没换就用本地那份。
//   2. 找差距。把整包读出来，和目录里已有的逐个比对：新有的游戏、资料变了的、封面缺着或者来源换了图的。
//      范围和 catalog:games --full 一样：主机、掌机、Windows 和 Mac 上正式发行、有正面封面的条目。
//   3. 处理差距，只处理差距：新建的、资料变了的写进去，要补要换的封面下了。
//      上一次没做完的（被图片服务器拦下的、下载断了的、中途停掉的）都在差距里，这次接着做。
//      没有差距就什么都不写，目录原样不动。
//      LaunchBox 会事后改条目的名字：同一组的版本都归到该在的那个作品下，挪过去的算“更新”，腾空的作品删掉。
//      目录里不留没有封面的版本：开始前和结束后各清一次（见 lib/launchbox.mts 的 dropUncoveredBefore、dropUncoveredAfter）。
//      来源把图撤了、图太大、格式认不出、这次没下到的都算，下次图能下了会重新导进来；有藏品的版本指着它时不删。
//      没下到封面的条目记在 launchbox/uncovered.json 里：头一回没下到，下次运行照试；连着两回没下到就隔 3 天、
//      再往后隔 7 天再试，来源换了图不用等。不记的话，来源上那几张坏图天天要重新导一遍、再删一遍，日志里天天报错。
//
// 用法：
//   npm run catalog:sync                  拿最新的、找差距、处理
//   npm run catalog:sync -- --dry-run     只看会改什么，目录不动（新的压缩包照样会下下来放好）
//   npm run catalog:sync -- --offline     不去服务器上看，只按本地那份 launchbox/Metadata.zip 找差距
//   npm run catalog:sync -- --file <文件>  按这份文件找差距（.zip、.xml 或 .json），不去服务器上拿，适合试东西
//   都可以加 --no-covers（只写资料，不下载封面；这时也不删没有封面的版本）和 --no-wait（被图片服务器拦了就停，不歇着等）。
//
// 被图片服务器拦了默认歇两个小时再接着下，连着歇了三回还被拦才停，下次运行会接着补。
// 同时只能有一个导入在跑（和 catalog:games 共用一把锁，记在数据库里）：别的导入还在跑时这次不跑。
//
// 服务器上那份是哪一次记在 launchbox/sync-state.json 里，删了也不要紧，顶多把压缩包重新下一遍。
// 退出码：0 是正常，包括没有变化、别的导入还在跑所以这次没跑；1 是有没做完的，下次运行会接着做：
// 没拿到或者没核实到最新的数据、有版本出错、被图片服务器拦停了。拿不到封面、被删掉的版本不算出错。定时跑的写法见 README。
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { METADATA_URL, SOURCE } from "../src/lib/catalog/launchbox.ts";
import {
  archiveFingerprint,
  needDownload,
  readRemoteArchive,
  rememberUncovered,
  skipUncovered,
  type RemoteArchive,
  type SyncPlan,
  type SyncState,
  type Uncovered,
} from "../src/lib/catalog/launchbox-sync.ts";
import { importedState } from "../src/lib/catalog/store.ts";
import { CATALOG_USER_AGENT } from "../src/lib/catalog/user-agent.ts";
import { openDb, openImportLock, option } from "./lib/cli.mts";
import { BlockedError, reportBlocked } from "./lib/douban-page.mts";
import { tallyLine } from "./lib/import-works.mts";
import {
  DEFAULT_ALIASES,
  DEFAULT_UNCOVERED,
  DEFAULT_ZIP,
  applySync,
  catalogEditions,
  countWorks,
  dropUncoveredAfter,
  dropUncoveredBefore,
  goneCount,
  isMetadataZip,
  missingTitles,
  pickFull,
  readAliases,
  readGames,
  readPlatforms,
  readUncovered,
  sleep,
  writeUncovered,
  type SyncRun,
} from "./lib/launchbox.mts";

const USAGE =
  "用法：npm run catalog:sync [-- --dry-run] [--offline] [--file <文件>] [--no-covers] [--no-wait]";

// 上次同步时服务器上那份压缩包的样子记在这里，和压缩包放在一起
const STATE = "launchbox/sync-state.json";
const CHECK_TIMEOUT_MS = 30_000;
// 100 多 MB，网速慢的时候也要给它足够的时间
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const DOWNLOAD_ATTEMPTS = 2;
const DOWNLOAD_RETRY_MS = 30_000;
// 被图片服务器拦了之后最多歇几回（一回两个小时），超了就停，下次运行再接着
const MAX_WAITS = 3;

const dryRun = process.argv.includes("--dry-run");
const skipCover = process.argv.includes("--no-covers");
const noWait = process.argv.includes("--no-wait");
const given = option("--file");
// 自己给了文件、或者加了 --offline，就不去服务器上拿
const online = !given && !process.argv.includes("--offline");
const file = given ?? DEFAULT_ZIP;
// 没下到封面的条目记在压缩包旁边，下回不天天去试。按 --file 给的文件比时不记：测试数据和真数据的编号不通用
const uncoveredPath = file === DEFAULT_ZIP ? DEFAULT_UNCOVERED : null;

// ---------- 说出来 ----------

// 定时跑的时候输出都进了日志，要紧的几句话带上时间，事后好对着看是哪一天走到哪一步
const pad = (value: number) => String(value).padStart(2, "0");
const stamp = () => {
  const now = new Date();
  return `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
};
const say = (message: string) => console.log(`[${stamp()}] ${message}`);
const warn = (message: string) => console.error(`[${stamp()}] ${message}`);
const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));
const mb = (bytes: number | null) =>
  bytes === null ? "不知道多大" : `${(bytes / 1048576).toFixed(1)} MB`;

// ---------- 最新的压缩包 ----------

/** 上次记下来的。没有、或者读不出来，就当没记过：顶多把压缩包重新下一遍。 */
async function readState(): Promise<SyncState | null> {
  try {
    const state: unknown = JSON.parse(await readFile(STATE, "utf8"));
    return typeof state === "object" && state !== null && "remote" in state
      ? (state as SyncState)
      : null;
  } catch {
    return null;
  }
}

/** 记下来。先写到旁边的临时文件再改名，写到一半断了也不会留下半截。 */
async function writeState(state: SyncState): Promise<void> {
  await writeFile(`${STATE}.tmp`, `${JSON.stringify(state, null, 2)}\n`);
  await rename(`${STATE}.tmp`, STATE);
}

/** 服务器上那份压缩包现在是什么样。问不到时是 null。 */
async function checkRemote(): Promise<RemoteArchive | null> {
  try {
    const response = await fetch(METADATA_URL, {
      method: "HEAD",
      headers: { "User-Agent": CATALOG_USER_AGENT },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`服务器回了 ${response.status}`);
    return readRemoteArchive(response.headers);
  } catch (error) {
    warn(`看不到服务器上的压缩包（${describe(error)}），先用本地那份，下次运行再试。`);
    return null;
  }
}

/** 把压缩包下到 target。下完了和服务器说的大小对不上就当没下到。 */
async function download(target: string): Promise<void> {
  const response = await fetch(METADATA_URL, {
    headers: { "User-Agent": CATALOG_USER_AGENT },
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`服务器回了 ${response.status}`);
  const expected = readRemoteArchive(response.headers).length;
  const data = Buffer.from(await response.arrayBuffer());
  if (expected !== null && data.byteLength !== expected) {
    throw new Error(`没下全：应该是 ${expected} 个字节，下到 ${data.byteLength} 个`);
  }
  await writeFile(target, data);
}

interface Fetched {
  // 本地这份压缩包是什么时候从服务器上下的；自己放进来的、没从服务器下过时是 null
  downloadedAt: string | null;
  // 服务器上有新的，却没下到，这次用的是旧的那份。记下来的状态不动，下次运行再下
  outdated: boolean;
}

/**
 * 把最新的压缩包放在 file 上：该下就下，不该下就用本地那份。
 * remote 是服务器上现在那一份的样子，state 是上次记下来的。
 * 下不下来就先用本地那份（没有本地那份才算失败），所以调用方要接着同步，只是记下退出码。
 */
async function fetchLatest(
  remote: RemoteArchive | null,
  state: SyncState | null,
): Promise<Fetched> {
  const local = await stat(file).then(
    (info) => info.size,
    () => null,
  );
  const known = state ? archiveFingerprint(state.remote) : null;
  if (local !== null && !needDownload(remote, known, local === remote?.length)) {
    if (remote) {
      say(
        known === null
          ? "第一次运行，没记过服务器上是哪一份；本地那份的大小和服务器上的一样，就当它是同一份。"
          : `服务器上还是上次那份（${remote.lastModified ?? "不知道什么时候"}发布的），不用重新下。`,
      );
    }
    return { downloadedAt: state?.downloadedAt ?? null, outdated: false };
  }

  say(
    `服务器上换了新的一份（${remote?.lastModified ?? "不知道什么时候"}发布的，${mb(remote?.length ?? null)}），下载中…`,
  );
  const started = Date.now();
  // 先下到旁边，验过了再换掉旧的：下到一半的不能算数
  const part = `${file}.part`;
  for (let attempt = 1; ; attempt++) {
    try {
      await mkdir(dirname(file), { recursive: true });
      await download(part);
      if (!(await isMetadataZip(part))) {
        throw new Error(
          "下下来的不是一份完整的 Metadata.zip：里面找不到 Metadata.xml 和 Platforms.xml",
        );
      }
      await rename(part, file);
      break;
    } catch (error) {
      await rm(part, { force: true });
      if (attempt < DOWNLOAD_ATTEMPTS) {
        warn(`没下到（${describe(error)}），${DOWNLOAD_RETRY_MS / 1000} 秒后再试一次。`);
        await sleep(DOWNLOAD_RETRY_MS);
        continue;
      }
      if (local !== null) {
        warn(`新的压缩包没下到（${describe(error)}），先按本地那份同步，下次运行再试。`);
        return { downloadedAt: state?.downloadedAt ?? null, outdated: true };
      }
      throw new Error(`新的压缩包没下到（${describe(error)}），本地也没有 ${file}，没法同步。`);
    }
  }
  say(`下好了，用时 ${Math.round((Date.now() - started) / 1000)} 秒。`);
  return { downloadedAt: new Date().toISOString(), outdated: false };
}

// ---------- 同步 ----------

const { db, close } = openDb();
const started = Date.now();
// 这次同步，写到了哪儿记在它的 tally 上。预演时那里一直是空的
let sync: SyncRun | undefined;
// 比对的结果，最后按它说“没有变化”还是报写了多少
let plan: SyncPlan | undefined;
// 有没做完的事：没核实到最新的数据、有版本出错
let incomplete = false;

async function run(locked: boolean): Promise<void> {
  // 有导入还在跑的时候（只有预演会这样），不去换压缩包，只按本地这份比
  const fromServer = online && locked;
  let latest: SyncState | null = null;

  // 1. 最新的压缩包
  if (fromServer) {
    const state = await readState();
    const remote = await checkRemote();
    const fetched = await fetchLatest(remote, state);
    // 问不到服务器上是哪一份，就不知道手里这份是不是最新的
    if (!remote || fetched.outdated) incomplete = true;
    // 只有本地这份确实就是服务器上那一份时才记：没下到新的还记，下次就不下了
    if (remote && !fetched.outdated) {
      latest = {
        remote,
        downloadedAt: fetched.downloadedAt,
        syncedAt: state?.syncedAt ?? null,
      };
      await writeState(latest);
    }
  } else if (!existsSync(file)) {
    throw new Error(
      given
        ? `找不到 ${given}。\n${USAGE}`
        : `找不到 ${file}。去掉 --offline 它会自己去下，或者到 ${METADATA_URL} 下载后放进 launchbox/ 目录。\n${USAGE}`,
    );
  }

  // 2. 找差距：读出整包，挑出范围内的和以前导过的，和目录里逐个比
  console.log(`读取 ${file}…`);
  const all = await readGames(file);
  const categories = await readPlatforms(file);
  console.log(`一共 ${all.length} 个条目。`);
  // 目录里不留没有封面的版本：先把以前留下的删掉，再读目录里现在有什么。只写资料（--no-covers）时不动
  if (!skipCover) await dropUncoveredBefore(db, dryRun);
  const known = await importedState(db, SOURCE);
  // 以前导过的条目。它们即使现在不在范围内了也跟着更新，不删
  const imported = new Set(known.editionIds.map((id) => id.slice(0, id.indexOf(":"))));
  const hasAliases = existsSync(DEFAULT_ALIASES);
  const aliases = hasAliases
    ? await readAliases(DEFAULT_ALIASES)
    : { entries: [], byTitle: new Map<string, readonly string[]>() };
  // 别名清单里写了、数据里却没有的名字，多半是写错了，说出来好改
  const unknown = missingTitles(
    all,
    aliases.entries.map((entry) => entry.title),
  );
  if (unknown.length > 0) {
    console.log(`别名清单里有 ${unknown.length} 个作品名在数据里没找到：${unknown.join("、")}`);
  }
  if (categories.size === 0) {
    console.log("这份文件里没有 Platforms.xml，全量只按平台名认 Windows 和 Mac。");
  }
  // 上回没下到封面的条目，来源没换图、还没到再试的时候，这次不导
  const uncovered = uncoveredPath ? await readUncovered(uncoveredPath) : new Map<string, Uncovered>();
  const waiting = skipUncovered(pickFull(all, imported, categories), imported, uncovered);
  const picked = waiting.picked;
  if (waiting.skipped.size > 0) {
    console.log(`${waiting.skipped.size} 个条目上回没下到封面，来源也没换图、还没到再试的时候，这次先不导。`);
  }
  const editions = catalogEditions(picked, all, known, aliases.byTitle);
  const { works, aliased } = countWorks(picked, aliases.byTitle);
  console.log(
    `全量 ${picked.length} 个条目：${works} 个作品、${editions.length} 个版本` +
      (hasAliases ? `，其中 ${aliased} 个作品有别名（${DEFAULT_ALIASES}）` : "") +
      "。",
  );

  // 3. 处理差距。没人守着，日志里得看得出改了什么，所以正式运行也把差距列出来
  const run: SyncRun = {
    db,
    editions,
    known,
    gone: goneCount(imported, picked),
    skipCover,
    dryRun,
    limit: 0,
    // 被拦了就歇一会儿接着下；歇够了 MAX_WAITS 回还被拦才停
    keepGoing: !noWait,
    maxWaits: MAX_WAITS,
    listChanges: true,
    tally: undefined,
  };
  sync = run;
  plan = await applySync(run);
  // 这次没下到封面的不留到下次，记下来隔几天再试。删掉的不算出了错：目录里没留下没做完的
  if (!skipCover && !dryRun) {
    const removed = await dropUncoveredAfter(run, uncoveredPath !== null);
    // 记录有增有减才写：没下到的记上新的一笔，上回记着的这回下到了、或者数据里没有了的销掉
    if (uncoveredPath && (removed.keys.length > 0 || waiting.skipped.size !== uncovered.size)) {
      await writeUncovered(uncoveredPath, rememberUncovered(uncovered, waiting.skipped, removed.keys, all));
    }
  }
  // 同步完了记下这一笔。预演不算同步过
  if (latest && !dryRun) {
    await writeState({ ...latest, syncedAt: new Date().toISOString() });
  }
}

try {
  const release = await openImportLock();
  // 没拿到锁：正式运行就让开。预演不动目录，可以照常比，只是别去换压缩包
  const locked = release !== null;
  if (!locked && !dryRun) {
    say("另一个导入脚本（catalog:games 或者 catalog:sync）还在跑，这次不跑，等它跑完再来。");
  } else {
    if (!locked && online) say("有导入还在跑：预演不去换压缩包，只按本地这份比对。");
    try {
      await run(locked);
    } finally {
      await release?.();
    }
  }
} catch (error) {
  // 被图片服务器拦停了：已导入的都在库里了，下次运行会接着补
  if (!(error instanceof BlockedError)) throw error;
  reportBlocked(error);
} finally {
  const seconds = Math.round((Date.now() - started) / 1000);
  const nothing = plan !== undefined && plan.todo.length === 0 && plan.ratings.size === 0;
  const tally = sync?.tally;
  if (tally && !nothing) {
    console.log(`${tallyLine(tally, "个版本", skipCover)}，用时 ${seconds} 秒。`);
    if (tally.failed > 0) {
      warn(`${tally.failed} 个版本出了错，下次运行会接着补。`);
      incomplete = true;
    }
  } else if (nothing) {
    // 比对下来一个都不用写：这一轮目录原样不动
    say(`没有变化，目录和这份压缩包对得上，什么都不用写。用时 ${seconds} 秒。`);
  } else {
    console.log(`用时 ${seconds} 秒。`);
  }
  await close();
  if (incomplete) process.exitCode = 1;
}
