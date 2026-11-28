// 录入时按 ISBN 去豆瓣找一本书，找到就写进公共目录。
// 和导入脚本一个规矩：请求前等 4 到 6 秒、一次一个、如实写明是哪个程序；被拦就停下，不绕。
// 数据库连接由调用方传入，fetch 和写库的函数也可以换成假的，方便测试。

import { randomInt } from "node:crypto";
import { blockedMessage, looksBlocked } from "./douban-block.ts";
import { normalizeIsbn, parseSubjectPage, subjectIdFromUrl } from "./douban.ts";
import { downloadCover, importBook, storeCover, type ImportOptions, type ImportOutcome } from "./store.ts";
import { CATALOG_USER_AGENT } from "./user-agent.ts";

// 和 scripts/lib/cli.mts 里 openDb 给回来的连接是同一个类型，这里只用到传进去这一步
type Db = Parameters<typeof importBook>[0];

export type IsbnLookup =
  // 找到了，已经写进公共目录。coverMissing 表示书进去了，只是封面没下到
  | { status: "found"; outcome: ImportOutcome; coverMissing: boolean }
  // 豆瓣没有收录这个 ISBN
  | { status: "not_found" }
  // 被豆瓣拦了，message 是一句说明
  | { status: "blocked"; message: string };

export interface IsbnLookupOptions extends ImportOptions {
  fetchImpl?: typeof fetch;
  // 请求前等多久。默认和脚本一样 4 到 6 秒，测试里传 0
  pauseMs?: () => Promise<void>;
  // 怎么把书写进目录。平时用 importBook，测试里换成假的
  importBookImpl?: typeof importBook;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// 豆瓣图书的地址。测试时用 DOUBAN_BOOK_ORIGIN 换成一台假的服务器，不碰真的豆瓣
const ORIGIN = process.env.DOUBAN_BOOK_ORIGIN ?? "https://book.douban.com";

/** 豆瓣按 ISBN 找书的地址，会跳到这本书的条目页。 */
export const isbnUrl = (isbn: string) => `${ORIGIN}/isbn/${isbn}/`;

/**
 * 去豆瓣找这个 ISBN 对应的书，找到就导入公共目录。
 * 扫到的 ISBN 用在导入的条目上：条目页上写的可能是旧版的 10 位写法。
 */
export async function lookupBookByIsbn(
  db: Db,
  isbn: string,
  options: IsbnLookupOptions = {},
): Promise<IsbnLookup> {
  const {
    fetchImpl = fetch,
    pauseMs = () => sleep(randomInt(4000, 6000)),
    importBookImpl = importBook,
    skipCover,
    ...rest
  } = options;
  const importOptions: ImportOptions = { ...rest };

  const url = isbnUrl(isbn);
  await pauseMs();
  const response = await fetchImpl(url, {
    headers: {
      "User-Agent": CATALOG_USER_AGENT,
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });

  // 这个 ISBN 豆瓣没有收录
  if (response.status === 404) return { status: "not_found" };
  const html = await response.text();
  const landed = response.url || url;
  if (looksBlocked(response.status, landed, html)) {
    return { status: "blocked", message: blockedMessage(response.status, landed) };
  }
  const subjectId = subjectIdFromUrl(landed);
  // 打开的不是条目页，比如被带到了搜索页
  const book = subjectId ? parseSubjectPage(html, subjectId) : null;
  if (!subjectId || !book) return { status: "not_found" };

  // 先把资料写进去，封面另外下。封面下不到不算没找到：书已经在目录里了，以后能补
  const outcome = await importBookImpl(db, { ...book, isbn: normalizeIsbn(isbn) ?? book.isbn }, { ...importOptions, skipCover: true });
  if (skipCover || outcome.coverMediaId || !book.coverUrl) {
    return { status: "found", outcome, coverMissing: outcome.coverMediaId === null };
  }

  let coverMissing = true;
  try {
    const data = await downloadCover(book.coverUrl, { ...importOptions, fetchImpl });
    if (data) {
      const media = await storeCover(db, { editionId: outcome.editionId! }, data, book.coverUrl);
      outcome.coverMediaId = media.id;
      outcome.coverAdded = true;
      coverMissing = false;
    }
  } catch {
    // 多半是图片服务器拒绝了这张封面（下得太多它会返回 403）。书已经进目录了，封面以后再补
  }
  return { status: "found", outcome, coverMissing };
}
