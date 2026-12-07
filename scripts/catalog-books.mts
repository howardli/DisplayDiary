// 把豆瓣读书的热门书导进公共目录，录入时可以直接引用。
//
// 用法：
//   npm run catalog:books                                 Top 250
//   npm run catalog:books -- --tag 小说,历史 --pages 5     每个标签取前几页，一页 20 条
//   npm run catalog:books -- --doulist 45097500 --min-rating 9 --min-votes 5000
//                                                        从豆瓣用户整理的高分书单里补经典，只留 9 分以上、5000 人以上评价的
//   npm run catalog:books -- --subject 36892731            指定的条目
//   npm run catalog:books -- --file books.json            从准备好的 JSON 导入，不访问豆瓣
//   npm run catalog:books -- --refresh                    已经导进来的条目逐个重读条目页，版本上的资料和原始资料换成现在的，
//                                                        作品的作者也按名下的版本重算（见 src/lib/catalog/book-works.ts）
//                                                        （原始资料以前存得不全：作者、译者、ISBN、装帧和完整的出版日期没有留）
// 都可以加 --limit 50（本次最多处理多少条）和 --no-covers（只写资料，不下载封面）。
//
// 可以重复运行：导过的条目会跳过，缺的封面会补上；指定 --subject、--refresh 重读过的，资料按条目页上现在的换。
// 访问豆瓣的规矩（放慢速度、被拦就停、如实标明身份）写在 scripts/lib/douban-page.mts 里。
import { readFile } from "node:fs/promises";
import { and, eq, isNull, sql } from "drizzle-orm";
import { editions, externalIds, works } from "../src/db/schema.ts";
import {
  parseListPage,
  parseSubjectPage,
  type DoubanBook,
  type DoubanListing,
} from "../src/lib/catalog/douban/book.ts";
import {
  DOULIST_PAGE_SIZE,
  doulistPageUrl,
  keepMostRated,
  parseDoulistPage,
  parseDoulistTotal,
  passesThreshold,
} from "../src/lib/catalog/douban/book-lists.ts";
import { BlockedError, NotFoundError } from "../src/lib/catalog/douban/block.ts";
import { openDb, option } from "./lib/cli.mts";
import { fetchPage, pauseBetweenCovers, reportBlocked } from "./lib/douban-page.mts";
import { findCoverId, findEdition } from "../src/lib/catalog/store/lookup.ts";
import { importBook } from "../src/lib/catalog/store/books.ts";
import { CoverRefusedError } from "../src/lib/catalog/store/covers.ts";
import type { ImportOptions } from "../src/lib/catalog/store/types.ts";

const USAGE =
  "用法：npm run catalog:books [-- --tag 小说,历史 --pages 5 | --doulist <编号> [--min-rating 9 --min-votes 5000] | --subject <编号> | --file <json> | --refresh | --limit <条数> | --no-covers]";

const subject = option("--subject");
const file = option("--file");
const refresh = process.argv.includes("--refresh");
const tags = option("--tag")
  ?.split(/[，,]/)
  .map((tag) => tag.trim())
  .filter(Boolean);
const doulists = option("--doulist")
  ?.split(/[，,]/)
  .map((id) => id.trim())
  .filter(Boolean);
const pages = Number(option("--pages") ?? "3");
// 门槛：评分和评价人数。是 0 就不管这一项，所以对 Top 250 和标签页没有影响
const minRating = Number(option("--min-rating") ?? "0");
const minVotes = Number(option("--min-votes") ?? "0");
const limit = Number(option("--limit") ?? "0");
const skipCover = process.argv.includes("--no-covers");
if (
  Number.isNaN(pages) ||
  pages < 1 ||
  pages > 50 ||
  Number.isNaN(minRating) ||
  minRating < 0 ||
  minRating > 10 ||
  Number.isNaN(minVotes) ||
  minVotes < 0 ||
  Number.isNaN(limit) ||
  limit < 0 ||
  // 重读和挑着导是两回事，不一起用
  (refresh && (subject || file || tags || doulists))
) {
  console.error(USAGE);
  process.exit(1);
}
const threshold = { minRating, minVotes };

const options: ImportOptions = { skipCover, coverReferer: "https://book.douban.com/" };

// 除了编号、书名和封面，其余都不知道的一条
const emptyBook: DoubanBook = {
  subjectId: "",
  title: "",
  author: null,
  translator: null,
  publisher: null,
  publishDate: null,
  isbn: null,
  binding: null,
  coverUrl: null,
  rating: null,
  votes: null,
};

/** 候选的条目，重复的只留一个。 */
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

  if (refresh) {
    // 目录里从豆瓣导进来的书，热度高的在前：先做完常被选到的那些。只看公共目录里的版本
    const imported = await db
      .select({
        subjectId: externalIds.externalId,
        title: sql<string>`coalesce(${externalIds.raw} ->> 'title', '')`,
        popularity: works.popularity,
      })
      .from(externalIds)
      .innerJoin(editions, eq(externalIds.editionId, editions.id))
      .innerJoin(works, eq(editions.workId, works.id))
      .where(and(eq(externalIds.source, "douban"), isNull(works.ownerSpaceId), isNull(editions.ownerSpaceId)));
    return imported
      .sort(
        (a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || a.subjectId.localeCompare(b.subjectId),
      )
      .map(({ subjectId, title }) => ({ subjectId, title, coverUrl: null }));
  }

  if (doulists) {
    for (const id of doulists) {
      // 读到清单的末尾为止。页面上写着“全部(N)”，按它算；读不出来就一直读到空页
      let total: number | null = null;
      for (let start = 0; total === null || start < total; start += DOULIST_PAGE_SIZE) {
        console.log(`读取书单 ${id} 的第 ${start / DOULIST_PAGE_SIZE + 1} 页…`);
        const html = await fetchPage(doulistPageUrl(id, start));
        const items = parseDoulistPage(html);
        total ??= parseDoulistTotal(html);
        // 这一页一条都读不出来，就是到头了（或者页面变了）
        if (items.length === 0) break;
        for (const item of items) found.set(item.subjectId, item);
      }
    }
    // 同一本书的几个版本只留评价人数最多的；清单上的评分是收录时的，先按它筛一遍，
    // 省得打开不要的条目页
    const kept = keepMostRated([...found.values()]);
    const passing = kept.filter((item) => passesThreshold(item, threshold));
    console.log(
      `书单上一共 ${found.size} 条，同名的只留评价人数最多的还剩 ${kept.length} 条，其中 ${kept.length - passing.length} 条在清单上的评分或评价人数不够门槛。`,
    );
    return passing;
  }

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
const tally = { created: 0, updated: 0, skipped: 0, noCover: 0, failed: 0, below: 0, gone: 0 };

/** 导入一条，记一笔。返回这条是不是新导入的。 */
async function run(book: DoubanBook): Promise<boolean> {
  const name = book.title || book.subjectId;
  try {
    const outcome = await importBook(db, book, options);
    if (outcome.created) {
      tally.created++;
      console.log(`已导入：《${name}》`);
    } else if (outcome.changed) {
      // 重读的条目页上资料变了
      tally.updated++;
      console.log(`已按条目页更新：《${name}》`);
    } else {
      tally.skipped++;
      if (outcome.coverAdded) console.log(`补上了封面：《${name}》`);
    }
    // 这次没去找封面（--no-covers）的话，不用说没有封面
    if (!outcome.coverMediaId && !skipCover) {
      tally.noCover++;
      console.warn(`没有封面：《${name}》`);
    }
    // 这一轮去找过封面（下到了一张，或者去找了没下到）：歇一会儿再要下一张
    if (!skipCover && book.coverUrl && (outcome.coverAdded || !outcome.coverMediaId)) {
      await pauseBetweenCovers();
    }
    return outcome.created;
  } catch (error) {
    // 被图片服务器拒绝不算这一条出错，交给外面数着
    if (error instanceof CoverRefusedError) throw error;
    // 资料已经写进库里了，多半是封面下载到一半出错。再运行一次会补上封面。
    tally.failed++;
    console.warn(`《${name}》出了问题：`, error instanceof Error ? error.message : error);
    return false;
  }
}

// 图片服务器连着拒绝这么多张封面，就当它开始限制这台机器了，停下来
const MAX_REFUSED_IN_A_ROW = 3;
let refusedInARow = 0;

/** 导入一条。封面被图片服务器拒绝时记一笔；连着几张都被拒，就是它开始限制了，停下来。 */
async function importOne(book: DoubanBook): Promise<boolean> {
  try {
    const created = await run(book);
    refusedInARow = 0;
    return created;
  } catch (error) {
    if (!(error instanceof CoverRefusedError)) throw error;
    tally.noCover++;
    if (++refusedInARow >= MAX_REFUSED_IN_A_ROW) {
      throw new BlockedError(
        `图片服务器连着拒绝了 ${MAX_REFUSED_IN_A_ROW} 张封面（最后一张：${error.message}），看起来是被限制访问了。`,
      );
    }
    console.warn(`封面没有下到：《${book.title}》`);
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
      await importOne({ ...emptyBook, ...row, subjectId: String(row.subjectId) });
      if (limit && tally.created >= limit) break;
    }
  } else {
    const listings = await collectListings();
    console.log(`一共 ${listings.length} 个条目，开始逐个导入…`);
    let count = 0;
    for (const [index, listing] of listings.entries()) {
      const existing = await findEdition(db, "douban", listing.subjectId);
      // 导过的、封面也有的，不用再管。重读（--refresh）为的本来就是它们：照读
      if (!refresh && existing && (await findCoverId(db, existing.editionId))) {
        tally.skipped++;
        continue;
      }
      // --limit：挑着导时数的是新导入的，重读时处理过的都算
      if (limit && count >= limit && (refresh || !existing)) break;

      if (existing && listing.coverUrl) {
        // 导过但缺封面，比如上次中断在这里、或者上次图片服务器不肯给。清单上有封面地址，不用再取页面
        await importOne({
          ...emptyBook,
          subjectId: listing.subjectId,
          title: listing.title,
          coverUrl: listing.coverUrl,
        });
        continue;
      }

      // 条目页可能已经不在了：清单是别人维护的，收进去的书后来被删掉很正常。跳过它接着做
      let html: string;
      try {
        html = await fetchPage(`https://book.douban.com/subject/${listing.subjectId}/`);
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
        tally.gone++;
        console.warn(
          `[${index + 1}/${listings.length}] 《${listing.title}》的条目页已经不在了，跳过`,
        );
        continue;
      }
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
      // 清单上的评分是收录时的，条目页上的是现在的，以现在的为准
      if (!passesThreshold(book, threshold)) {
        tally.below++;
        console.log(
          `[${index + 1}/${listings.length}] 《${listing.title}》现在 ${book.rating ?? "还没有评分"} 分、${book.votes ?? 0} 人评价，不够门槛，跳过`,
        );
        continue;
      }
      if (await importOne(book)) count++;
      // 重读一个导过的：没有新建，也算处理过一条（--limit 数的是这个）
      else if (refresh && existing) count++;
    }
  }
} catch (error) {
  // 被拦，或者清单本身不存在了
  if (!(error instanceof BlockedError || error instanceof NotFoundError)) throw error;
  reportBlocked(error);
} finally {
  const seconds = Math.round((Date.now() - started) / 1000);
  const below = tally.below ? `，${tally.below} 条不够门槛` : "";
  const gone = tally.gone ? `，${tally.gone} 条的条目页已经不在了` : "";
  console.log(
    `\n新导入 ${tally.created} 条，按条目页更新 ${tally.updated} 条，已有 ${tally.skipped} 条，${tally.noCover} 条没有封面，${tally.failed} 条出错${below}${gone}，用时 ${seconds} 秒。`,
  );
  await close();
}
