// 把 IGDB 上的游戏导进公共目录，录入时可以直接引用。一个游戏是一个作品，带一张竖版封面；
// 平台、形态这些属于自己的信息，还是录入时自己填。
//
// 用法：
//   npm run catalog:games                        评分数最多的 1000 个
//   npm run catalog:games -- --top 3000          评分数最多的前 3000 个
//   npm run catalog:games -- --search "黑神话"    按名字搜，最多 50 个
//   npm run catalog:games -- --ids 1942,1030     指定 IGDB 的游戏编号
// 可以加 --no-covers 只写资料，不下载封面。
//
// 要先在 .env 里配好 IGDB_CLIENT_ID 和 IGDB_CLIENT_SECRET（在 Twitch 的开发者后台建一个应用就有）。
// 可以重复运行：导过的只更新资料，封面有了就不动。
import {
  fetchIgdbToken,
  gamesByIdsQuery,
  igdbQuery,
  localizationsQuery,
  pickChineseName,
  platformsQuery,
  popularGamesQuery,
  searchGamesQuery,
  toCatalogWork,
  type IgdbAuth,
  type IgdbGame,
  type IgdbLocalization,
  type IgdbPlatform,
} from "../src/lib/catalog/igdb.ts";
import { importWork, type ImportOptions } from "../src/lib/catalog/store.ts";
import { openDb, option } from "./lib/cli.mts";

const USAGE =
  "用法：npm run catalog:games [-- --top <个数> | --search <关键词> | --ids <编号,编号> | --no-covers]";

const top = Number(option("--top") ?? "1000");
const search = option("--search");
const ids = option("--ids")
  ?.split(/[，,]/)
  .map((id) => Number(id.trim()))
  .filter(Number.isInteger);
const skipCover = process.argv.includes("--no-covers");
if (Number.isNaN(top) || top < 1 || top > 100_000) {
  console.error(USAGE);
  process.exit(1);
}

// openDb 会顺带把 .env 读进来，所以要先调它，下面的环境变量才有值
const { db, close } = openDb();

const clientId = process.env.IGDB_CLIENT_ID;
const clientSecret = process.env.IGDB_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error(
    "缺少 IGDB_CLIENT_ID 或 IGDB_CLIENT_SECRET。在 Twitch 的开发者后台建一个应用，把两项填进 .env 再运行。",
  );
  await close();
  process.exit(1);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// IGDB 限制每秒 4 个请求。脚本本来就是一个接一个发的，这里再留出富余。
let lastRequestAt = 0;
async function query<T>(auth: IgdbAuth, endpoint: string, statement: string): Promise<T[]> {
  const wait = lastRequestAt + 400 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
  return igdbQuery<T>(auth, endpoint, statement);
}

/** 把一串编号按 500 个一组切开，查询语句里的列表不能太长。 */
function chunk<T>(items: T[]): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += 500) {
    groups.push(items.slice(index, index + 500));
  }
  return groups;
}

const started = Date.now();
try {
  console.log("获取 IGDB 的访问令牌…");
  const auth: IgdbAuth = { clientId, accessToken: await fetchIgdbToken(clientId, clientSecret) };

  console.log("读取平台列表…");
  const platforms = new Map<number, IgdbPlatform>();
  for (const platform of await query<IgdbPlatform>(auth, "platforms", platformsQuery())) {
    platforms.set(platform.id, platform);
  }

  const games: IgdbGame[] = [];
  if (ids?.length) {
    console.log(`读取指定的 ${ids.length} 个游戏…`);
    for (const group of chunk(ids)) {
      games.push(...(await query<IgdbGame>(auth, "games", gamesByIdsQuery(group))));
    }
  } else if (search) {
    console.log(`搜索“${search}”…`);
    games.push(...(await query<IgdbGame>(auth, "games", searchGamesQuery(search))));
  } else {
    console.log(`读取评分数最多的前 ${top} 个游戏…`);
    // 一页最多 500 个
    for (let offset = 0; offset < top; offset += 500) {
      const page = await query<IgdbGame>(
        auth,
        "games",
        popularGamesQuery(Math.min(500, top - offset), offset),
      );
      games.push(...page);
      console.log(`  已读到 ${games.length} 个`);
      if (page.length < 500) break;
    }
  }

  // 中文名。没有的话标题就用 IGDB 上的原名。
  const localizations: IgdbLocalization[] = [];
  for (const group of chunk(games.map((game) => game.id))) {
    localizations.push(
      ...(await query<IgdbLocalization>(auth, "game_localizations", localizationsQuery(group))),
    );
  }
  console.log(`开始导入 ${games.length} 个游戏…`);

  const options: ImportOptions = { skipCover };
  const tally = { created: 0, updated: 0, noCover: 0, failed: 0, chinese: 0 };
  for (const [index, game] of games.entries()) {
    const label = `[${index + 1}/${games.length}]`;
    const chineseName = pickChineseName(localizations, game);
    if (chineseName) tally.chinese++;
    const input = toCatalogWork(game, { chineseName, platforms });
    try {
      const outcome = await importWork(db, input, options);
      if (outcome.created) {
        tally.created++;
        const cover = outcome.coverMediaId ? "" : "（IGDB 上没有封面）";
        console.log(`${label} 已导入${cover}：《${input.title}》`);
      } else {
        tally.updated++;
        if (outcome.coverAdded) console.log(`${label} 补上了封面：《${input.title}》`);
      }
      if (!outcome.coverMediaId) tally.noCover++;
    } catch (error) {
      // 资料已经写进库里了，多半是封面下载到一半出错。再运行一次会补上封面。
      tally.failed++;
      console.warn(
        `${label} 《${input.title}》出了问题：`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    `\n新导入 ${tally.created} 个，更新 ${tally.updated} 个，其中 ${tally.chinese} 个用了中文名，${tally.noCover} 个没有封面，${tally.failed} 个出错，用时 ${seconds} 秒。`,
  );
} finally {
  await close();
}
