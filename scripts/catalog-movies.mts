// 把豆瓣电影导进公共目录，录入时可以直接引用。一部电影是一个作品，带一张海报；
// 介质、区码这些属于自己的信息，还是录入时自己填。
//
// 用法：
//   npm run catalog:movies                        Top 250
//   npm run catalog:movies -- --pages 2           只取前几页，一页 25 部
//   npm run catalog:movies -- --doulist 240962,243559 --min-rating 8.5
//                                                  从豆瓣用户整理的高分片单里补经典，只留 8.5 分以上的
//   npm run catalog:movies -- --file movies.json  从准备好的 JSON 导入，不访问豆瓣
// 都可以加 --limit 50（本次最多新导入多少条）和 --no-covers（只写资料，不下载海报）。
//
// 片单只读它自己的页面：每一项都自带海报、中英文片名、导演、主演、类型、国家和年份，
// 用不着逐部打开条目页（那一页豆瓣已经不给不登录的访问了）。
//
// 可以重复运行：Top 250 导过的只更新资料，海报有了就不动；片单里导过的（比如已经在 Top 250 里的）跳过。
// 访问豆瓣的规矩（放慢速度、被拦就停、如实标明身份）写在 scripts/lib/douban-page.mts 里。
import { readFile } from "node:fs/promises";
import {
  parseMovieListPage,
  toMovieFromListItem,
  toMovieWork,
  type DoubanMovie,
} from "../src/lib/catalog/douban-media.ts";
import {
  DOULIST_PAGE_SIZE,
  doulistPageUrl,
  keepMostRated,
  parseDoulistPage,
  parseDoulistTotal,
  passesThreshold,
} from "../src/lib/catalog/douban-lists.ts";
import { findCoverId, findWork, type ImportOptions } from "../src/lib/catalog/store.ts";
import { openDb, option } from "./lib/cli.mts";
import {
  BlockedError,
  fetchPage,
  NotFoundError,
  reportBlocked,
} from "./lib/douban-page.mts";
import { importWorks, tallyLine, type Tally } from "./lib/import-works.mts";

const USAGE =
  "用法：npm run catalog:movies [-- --pages <页数> | --doulist <编号,编号> [--min-rating 8.5] | --file <json> | --limit <条数> | --no-covers]";

// Top 250 一页 25 部，一共 10 页
const PAGE_SIZE = 25;
const PAGES = 10;

const file = option("--file");
const doulists = option("--doulist")
  ?.split(/[，,]/)
  .map((id) => id.trim())
  .filter(Boolean);
const pages = Number(option("--pages") ?? String(PAGES));
// 门槛只对片单有意义：Top 250 本身就是一份榜单，照单全收
const minRating = Number(option("--min-rating") ?? "0");
const limit = Number(option("--limit") ?? "0");
const skipCover = process.argv.includes("--no-covers");
if (
  Number.isNaN(pages) ||
  pages < 1 ||
  pages > PAGES ||
  Number.isNaN(minRating) ||
  minRating < 0 ||
  minRating > 10 ||
  Number.isNaN(limit) ||
  limit < 0
) {
  console.error(USAGE);
  process.exit(1);
}

// 豆瓣的图不带 Referer 会拒绝，所以指明是从哪个站点的页面上看到的
const options: ImportOptions = { skipCover, coverReferer: "https://movie.douban.com/" };

// 除了编号和片名，其余都不知道的一条
const emptyMovie: DoubanMovie = {
  subjectId: "",
  title: "",
  originalTitle: null,
  director: null,
  cast: null,
  year: null,
  countries: [],
  genres: [],
  coverUrl: null,
  rating: null,
  votes: null,
  rank: null,
  quote: null,
};

const { db, close } = openDb();

/** Top 250，按页取。 */
async function collectTop250(): Promise<DoubanMovie[]> {
  const movies = new Map<string, DoubanMovie>();
  for (let page = 0; page < pages; page++) {
    console.log(`读取 Top 250 的第 ${page + 1} 页…`);
    const html = await fetchPage(`https://movie.douban.com/top250?start=${page * PAGE_SIZE}`);
    const items = parseMovieListPage(html);
    // 一条都读不出来，通常是页面变了，后面的也不用看了
    if (items.length === 0) break;
    for (const item of items) {
      if (!movies.has(item.subjectId)) movies.set(item.subjectId, item);
    }
  }
  console.log(`一共读到 ${movies.size} 部电影。`);
  return [...movies.values()];
}

/**
 * 几份片单，一页一页读到底。
 * 片单是按评分从高到低收的，但评分会变（有的掉到了 8.5 以下），所以按页面上现在显示的再筛一遍。
 */
async function collectFromDoulists(): Promise<DoubanMovie[]> {
  const found = new Map<string, DoubanMovie>();
  let below = 0;
  for (const id of doulists ?? []) {
    // 读到清单的末尾为止。页面上写着“全部(N)”，按它算；读不出来就一直读到空页
    let total: number | null = null;
    for (let start = 0; total === null || start < total; start += DOULIST_PAGE_SIZE) {
      console.log(`读取片单 ${id} 的第 ${start / DOULIST_PAGE_SIZE + 1} 页…`);
      const html = await fetchPage(doulistPageUrl(id, start));
      const items = parseDoulistPage(html);
      total ??= parseDoulistTotal(html);
      // 这一页一条都读不出来，就是到头了（或者页面变了）
      if (items.length === 0) break;
      for (const item of items) {
        if (!passesThreshold(item, { minRating })) {
          below++;
          continue;
        }
        const movie = toMovieFromListItem(item);
        if (!found.has(movie.subjectId)) found.set(movie.subjectId, movie);
      }
    }
  }
  const movies = keepMostRated([...found.values()]);
  console.log(
    `片单上 ${below} 条不够门槛；够门槛的 ${found.size} 条，同名的只留评价人数最多的那个，还剩 ${movies.length} 部。`,
  );
  return movies;
}

const started = Date.now();
// 被豆瓣拦下来的话这里是空的，最后只报用时
let tally: Tally | undefined;

try {
  if (file) {
    const rows: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(rows)) throw new Error(`${file} 里应该是一个数组`);
    console.log(`从 ${file} 导入 ${rows.length} 条…`);
    const movies = (rows as Partial<DoubanMovie>[]).flatMap((row) => {
      if (!row?.subjectId || !row.title) {
        console.warn("跳过一条：缺少 subjectId 或 title", row);
        return [];
      }
      return [
        {
          ...emptyMovie,
          ...row,
          subjectId: String(row.subjectId),
          countries: row.countries ?? [],
          genres: row.genres ?? [],
        },
      ];
    });
    tally = await importWorks(db, movies, toMovieWork, options, limit);
  } else {
    const collected = doulists ? await collectFromDoulists() : await collectTop250();
    let movies = collected;
    if (doulists) {
      // 片单里导过的（比如已经在 Top 250 里的）不动，除非它缺封面（比如上次下载的时候被拒了）
      const fresh: DoubanMovie[] = [];
      let kept = 0;
      for (const movie of collected) {
        const existing = await findWork(db, "douban-movie", movie.subjectId);
        if (existing && (await findCoverId(db, { workId: existing.workId }))) {
          kept++;
          continue;
        }
        fresh.push(movie);
      }
      console.log(`${kept} 部已经在目录里、封面也有，不用再导；要导的是 ${fresh.length} 部。`);
      movies = fresh;
    }
    console.log(`开始逐个导入 ${movies.length} 部…`);
    tally = await importWorks(db, movies, toMovieWork, options, limit);
  }
} catch (error) {
  // 被拦，或者片单本身不存在了
  if (!(error instanceof BlockedError || error instanceof NotFoundError)) throw error;
  reportBlocked(error);
} finally {
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    tally
      ? `${tallyLine(tally, "部", skipCover)}，用时 ${seconds} 秒。`
      : `用时 ${seconds} 秒。`,
  );
  await close();
}
