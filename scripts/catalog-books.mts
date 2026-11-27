// 把豆瓣读书的热门书导进公共目录，录入时可以直接引用。
//
// 用法：
//   npm run catalog:books                                 Top 250
//   npm run catalog:books -- --tag 小说,历史 --pages 5     每个标签取前几页，一页 20 条
//   npm run catalog:books -- --subject 36892731            指定的条目
//   npm run catalog:books -- --file books.json            从准备好的 JSON 导入，不访问豆瓣
// 都可以加 --limit 50（本次最多新导入多少条）和 --no-covers（只写资料，不下载封面）。
//
// 可以重复运行：导过的条目会跳过，缺封面的会补上。
// 豆瓣没有开放的接口，也不允许抓取，还可能封 IP，所以：
//   - 页面请求一次只发一个，之间隔 4 到 6 秒；
//   - 一旦发现被拦（状态码不对、被带到登录或验证页、页面上出现“异常请求”）就马上停。
//     已导入的都在库里，过几个小时再运行会从停下的地方继续；
//   - 请求里如实写明是哪个程序，不冒充浏览器。豆瓣因此拒绝的话就停下，不绕。
import { randomInt } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  parseListPage,
  parseSubjectPage,
  type DoubanBook,
  type DoubanListing,
} from "../src/lib/catalog/douban.ts";
import {
  findCoverId,
  findEdition,
  importBook,
  type ImportOptions,
} from "../src/lib/catalog/store.ts";
import { CATALOG_USER_AGENT } from "../src/lib/catalog/user-agent.ts";
import { openDb, option } from "./lib/cli.mts";

const USAGE =
  "用法：npm run catalog:books [-- --tag 小说,历史 --pages 5 | --subject <编号> | --file <json> | --limit <条数> | --no-covers]";

const subject = option("--subject");
const file = option("--file");
const tags = option("--tag")
  ?.split(/[，,]/)
  .map((tag) => tag.trim())
  .filter(Boolean);
const pages = Number(option("--pages") ?? "3");
const limit = Number(option("--limit") ?? "0");
const skipCover = process.argv.includes("--no-covers");
if (Number.isNaN(pages) || pages < 1 || pages > 50 || Number.isNaN(limit) || limit < 0) {
  console.error(USAGE);
  process.exit(1);
}

const options: ImportOptions = { skipCover, coverReferer: "https://book.douban.com/" };

// 除了编号、书名和封面，其余都不知道的一条
const emptyBook: DoubanBook = {
  subjectId: "",
  title: "",
  author: null,
  translator: null,
  publisher: null,
  publishYear: null,
  isbn: null,
  binding: null,
  coverUrl: null,
  rating: null,
  votes: null,
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 豆瓣把请求当成爬虫拦下来了。 */
class BlockedError extends Error {}

// 被拦时会被带到这些地址，或者页面上出现这些字样
const BLOCKED_URL = /passport\/login|accounts\.douban\.com|sec\.douban\.com|\/misc\/sorry/i;
const BLOCKED_TEXT = /异常请求|请输入验证码|请求过于频繁|操作频繁/;

/** 取一个豆瓣页面。两次请求之间隔 4 到 6 秒，发现被拦就抛出 BlockedError。 */
async function fetchPage(url: string): Promise<string> {
  await sleep(randomInt(4000, 6000));
  const response = await fetch(url, {
    headers: {
      "User-Agent": CATALOG_USER_AGENT,
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
    signal: AbortSignal.timeout(30_000),
  });
  const html = await response.text();
  const landed = response.url || url;
  if (
    !response.ok ||
    BLOCKED_URL.test(landed) ||
    BLOCKED_TEXT.test(html.slice(0, 20000))
  ) {
    throw new BlockedError(
      `豆瓣拒绝了请求（状态码 ${response.status}，最后停在 ${landed}），看起来是被限制访问了。`,
    );
  }
  return html;
}

/** 榜单上的条目，按出现先后，重复的只留第一个。 */
async function collectListings(): Promise<DoubanListing[]> {
  const found = new Map<string, DoubanListing>();
  const add = (html: string) => {
    const items = parseListPage(html);
    for (const item of items) {
      if (!found.has(item.subjectId)) found.set(item.subjectId, item);
    }
    // 一条都读不出来，通常是页面变了，后面的也不用看了
    return items.length > 0;
  };

  if (subject) return [{ subjectId: subject, title: "", coverUrl: null }];

  if (tags) {
    for (const tag of tags) {
      for (let page = 0; page < pages; page++) {
        console.log(`读取标签“${tag}”的第 ${page + 1} 页…`);
        const url = `https://book.douban.com/tag/${encodeURIComponent(tag)}?start=${page * 20}&type=T`;
        if (!(await add(await fetchPage(url)))) break;
      }
    }
    return [...found.values()];
  }

  // Top 250 一页 25 条
  for (let start = 0; start < 250; start += 25) {
    console.log(`读取 Top 250 的第 ${start / 25 + 1} 页…`);
    if (!(await add(await fetchPage(`https://book.douban.com/top250?start=${start}`)))) break;
  }
  return [...found.values()];
}

const { db, close } = openDb();
const started = Date.now();
const tally = { created: 0, skipped: 0, noCover: 0, failed: 0 };

/** 导入一条，记一笔。返回这条是不是新导入的。 */
async function run(book: DoubanBook): Promise<boolean> {
  const name = book.title || book.subjectId;
  try {
    const outcome = await importBook(db, book, options);
    if (outcome.created) {
      tally.created++;
      console.log(`已导入：《${name}》`);
    } else {
      tally.skipped++;
      if (outcome.coverAdded) console.log(`补上了封面：《${name}》`);
    }
    if (!outcome.coverMediaId) {
      tally.noCover++;
      console.warn(`没有封面：《${name}》`);
    }
    return outcome.created;
  } catch (error) {
    // 资料已经写进库里了，多半是封面下载到一半出错。再运行一次会补上封面。
    tally.failed++;
    console.warn(`《${name}》出了问题：`, error instanceof Error ? error.message : error);
    return false;
  }
}

try {
  if (file) {
    const rows: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(rows)) throw new Error(`${file} 里应该是一个数组`);
    console.log(`从 ${file} 导入 ${rows.length} 条…`);
    for (const row of rows as Partial<DoubanBook>[]) {
      if (!row?.subjectId || !row.title) {
        console.warn("跳过一条：缺少 subjectId 或 title", row);
        continue;
      }
      await run({ ...emptyBook, ...row, subjectId: String(row.subjectId) });
      if (limit && tally.created >= limit) break;
    }
  } else {
    const listings = await collectListings();
    console.log(`一共 ${listings.length} 个条目，开始逐个导入…`);
    let count = 0;
    for (const [index, listing] of listings.entries()) {
      const existing = await findEdition(db, "douban", listing.subjectId);
      // 导过的、封面也有的，不用再管
      const covered = existing && (await findCoverId(db, { editionId: existing.editionId }));
      if (covered) {
        tally.skipped++;
        continue;
      }
      if (!existing && limit && count >= limit) break;

      if (existing && listing.coverUrl) {
        // 导过但缺封面，比如上次中断在这里。榜单上有封面地址，不用再取页面
        await run({
          ...emptyBook,
          subjectId: listing.subjectId,
          title: listing.title,
          coverUrl: listing.coverUrl,
        });
        continue;
      }

      const html = await fetchPage(
        `https://book.douban.com/subject/${listing.subjectId}/`,
      );
      const book = parseSubjectPage(html, listing.subjectId);
      if (!book) {
        tally.failed++;
        console.warn(
          `[${index + 1}/${listings.length}] 《${listing.title}》的条目页读不出书的信息，跳过`,
        );
        continue;
      }
      // 条目页上没有封面时，用榜单上的
      book.coverUrl ??= listing.coverUrl;
      if (await run(book)) count++;
    }
  }
} catch (error) {
  if (!(error instanceof BlockedError)) throw error;
  console.error(`\n${error.message}`);
  console.error("已导入的都在库里了。建议过几个小时再运行一次，会从停下的地方继续。");
  process.exitCode = 1;
} finally {
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    `\n新导入 ${tally.created} 条，已有 ${tally.skipped} 条，${tally.noCover} 条没有封面，${tally.failed} 条出错，用时 ${seconds} 秒。`,
  );
  await close();
}
