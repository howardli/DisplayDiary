// 把 LaunchBox 游戏数据库里的游戏导进公共目录，录入时可以直接引用。
// 数据来自 https://gamesdb.launchbox-app.com/Metadata.zip：下载后放进 launchbox/ 目录就行，脚本直接读压缩包。
// 想每天自动拿最新的、把差距补上，用 npm run catalog:sync（scripts/catalog-sync.mts），不用手工下载。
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
// 新包里符合范围、库里没有的就是新增。LaunchBox 会事后改条目的名字：同一组的版本都归到该在的那个作品下
// （每个标题用编号最小的条目当作品的编号），挪过去的版本在汇总里算“更新”，腾空的作品删掉。
// 全量只留有封面的版本：同步开始前和结束后都会把没有封面的版本从目录里删掉（来源把图撤了、图太大、
// 格式认不出、这次没下到的都算），一个版本都不剩的作品一并删掉；有藏品的版本指着它时不删。加 --no-covers 只写资料时不删。
// 没下到封面的条目记在 launchbox/uncovered.json 里：头一回没下到，下次运行照试；连着两回没下到就隔 3 天、
// 再往后隔 7 天再试，来源换了图不用等。不记的话，来源上那几张坏图天天要重新导一遍、再删一遍。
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
// 同时只能有一个导入在跑（catalog:games 和 catalog:sync 之间有一把锁，记在数据库里）：
// 别的导入还在跑的时候这次不导，等它跑完再来。预演只读不写，不受这个限制。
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
import { existsSync } from "node:fs";
import { popularFirst, SOURCE, titleKey, type LaunchBoxEntry } from "../src/lib/catalog/launchbox.ts";
import { rememberUncovered, skipUncovered, type Uncovered } from "../src/lib/catalog/launchbox-sync.ts";
import { importedState } from "../src/lib/catalog/store.ts";
import { openDb, openImportLock, option } from "./lib/cli.mts";
import { BlockedError, reportBlocked } from "./lib/douban-page.mts";
import { tallyLine } from "./lib/import-works.mts";
import {
  DEFAULT_ALIASES,
  DEFAULT_UNCOVERED,
  DEFAULT_XML,
  DEFAULT_ZIP,
  applySync,
  catalogEditions,
  countWorks,
  dropUncoveredAfter,
  dropUncoveredBefore,
  goneCount,
  missingTitles,
  pickFull,
  readAliases,
  readGames,
  readNames,
  readPlatforms,
  readUncovered,
  writeUncovered,
  type SyncRun,
} from "./lib/launchbox.mts";

const USAGE =
  "用法：npm run catalog:games -- (--full | --platform <平台,平台> | --search <关键词> | --top <条数> | --names <名单> | --refresh)\n" +
  "     [--dry-run] [--min-ratings <评分数>] [--types Released,Unlicensed] [--file <文件>] [--aliases <别名清单>]\n" +
  "     [--limit <条数>] [--no-covers] [--keep-going] [--covered-only]";

// 弹球桌上借了游戏名字的条目（Zen Studios 的那些）不是那个游戏
const SKIPPED_PLATFORMS: readonly string[] = ["Pinball"];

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
// 没下到封面的条目记在它旁边，下回不天天去试。只有全量、读默认的数据库文件时才用：挑着导是当场要看结果的，
// 换了 --file 的测试数据和真数据的编号不通用，不记
const uncoveredPath = full && file === DEFAULT_ZIP ? DEFAULT_UNCOVERED : null;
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

const { db, close } = openDb();
const started = Date.now();
// 这次同步，写到了哪儿记在它的 tally 上。预演、或者还没开始写就被拦下来时那里是空的，最后只报用时
let sync: SyncRun | undefined;

/** 读数据、挑条目、比对、写入。比对和写入在 lib/launchbox.mts 的 applySync 里，这里管的是挑哪些。 */
async function importGames(): Promise<void> {
  console.log(`读取 ${file}…`);
  const all = await readGames(file);
  const categories = await readPlatforms(file);
  console.log(`一共 ${all.length} 个条目。`);

  // 全量只留有封面的版本：先把以前留下的没有封面的删掉，再读目录里现在有什么。只写资料（--no-covers）时不动
  if (full && !skipCover) await dropUncoveredBefore(db, dryRun);

  // 目录里已经有的。全量和刷新靠它认出导过的条目，比对也用它
  const known = await importedState(db, SOURCE);
  const imported = new Set(known.editionIds.map((id) => id.slice(0, id.indexOf(":"))));

  // 名单上要的作品。同一个作品在各个平台上的条目名字一样，所以按名字挑就把所有平台都带上了
  const names = namesPath ? await readNames(namesPath) : null;
  const named = names && new Set(names.map(titleKey));

  // 中文名和简称，按作品名对到这次要导的作品上
  const { entries: aliasEntries, byTitle: aliases } = aliasPath
    ? await readAliases(aliasPath)
    : { entries: [], byTitle: new Map<string, readonly string[]>() };

  let picked: LaunchBoxEntry[];
  if (full) {
    if (categories.size === 0) {
      console.log("这份文件里没有 Platforms.xml，全量只按平台名认 Windows 和 Mac。");
    }
    // 范围内的，加上以前导过的：以前导过、现在不在范围内的（按名单导的、别的平台上的）也跟着更新，不删
    picked = pickFull(all, imported, categories);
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
  if (names) {
    const missing = missingTitles(all, names);
    if (missing.length > 0)
      console.log(`名单里有 ${missing.length} 个名字在数据里没找到：${missing.join("、")}`);
  }
  if (aliasEntries.length > 0) {
    const unknown = missingTitles(
      all,
      aliasEntries.map((entry) => entry.title),
    );
    if (unknown.length > 0)
      console.log(`别名清单里有 ${unknown.length} 个作品名在数据里没找到：${unknown.join("、")}`);
  }

  // 全量时，上回没下到封面的条目来源没换图、还没到再试的时候，这次不导
  const uncovered = uncoveredPath ? await readUncovered(uncoveredPath) : new Map<string, Uncovered>();
  const waiting = full
    ? skipUncovered(picked, imported, uncovered)
    : { picked, skipped: new Set<string>() };
  picked = waiting.picked;
  if (waiting.skipped.size > 0) {
    console.log(`${waiting.skipped.size} 个条目上回没下到封面，来源也没换图、还没到再试的时候，这次先不导。`);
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
  const editions = catalogEditions(picked, all, known, aliases);
  const { works, aliased } = countWorks(picked, aliases);
  console.log(
    `${full ? "全量" : refresh ? "导过" : "选了"} ${picked.length} 个条目：${works} 个作品、${editions.length} 个版本` +
    (aliasPath ? `，其中 ${aliased} 个作品有别名（${aliasPath}）` : "") +
    "。",
  );
  // 以前导过、新数据里没有了的条目，库里的保持原样。挑着导的时候不算：没选中的并不是没有了
  const gone = full || refresh ? goneCount(imported, picked) : 0;

  const run: SyncRun = { db, editions, known, gone, skipCover, dryRun, limit, keepGoing, tally: undefined };
  sync = run;
  await applySync(run);
  // 这次没下到封面的不留到下次，记下来隔几天再试。删掉的不算出了错：目录里没留下没做完的
  if (full && !skipCover && !dryRun) {
    const removed = await dropUncoveredAfter(run, uncoveredPath !== null);
    // 记录有增有减才写：没下到的记上新的一笔，上回记着的这回下到了、或者数据里没有了的销掉
    if (uncoveredPath && (removed.keys.length > 0 || waiting.skipped.size !== uncovered.size)) {
      await writeUncovered(uncoveredPath, rememberUncovered(uncovered, waiting.skipped, removed.keys, all));
    }
  }
}

try {
  // 预演只读不写，不用锁
  const release = dryRun ? undefined : await openImportLock();
  if (release === null) {
    console.log(
      "另一个导入脚本（catalog:games 或者 catalog:sync）还在跑，这次不导，等它跑完再来。",
    );
  } else {
    try {
      await importGames();
    } finally {
      await release?.();
    }
  }
} catch (error) {
  // 被图片服务器拦了：已导入的都在库里了，过几个小时再运行会补上缺的封面
  if (!(error instanceof BlockedError)) throw error;
  reportBlocked(error);
} finally {
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    sync?.tally
      ? `${tallyLine(sync.tally, "个版本", skipCover)}，用时 ${seconds} 秒。`
      : `用时 ${seconds} 秒。`,
  );
  await close();
}
