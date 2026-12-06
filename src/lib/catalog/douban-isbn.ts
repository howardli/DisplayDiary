// 录入时按 ISBN 去豆瓣找一本书，找到就写进公共目录。贴过来的链接是按 ISBN 给的（book.douban.com/isbn/…）时走这条路。
// 取页面和下封面的规矩和导入脚本一样，写在 douban-live.ts 里；一次一个、被拦就停也在那里。
// 数据库连接由调用方传入，fetch 和写库的函数也可以换成假的，方便测试。

import { normalizeIsbn, parseSubjectPage, subjectIdFromUrl } from "./douban.ts";
import {
  BOOK_ORIGIN,
  fetchDoubanPage,
  importBookWithCover,
  type LiveOptions,
} from "./douban-live.ts";
import type { ImportOutcome } from "./store.ts";

// 和 scripts/lib/cli.mts 里 openDb 给回来的连接是同一个类型，这里只用到传进去这一步
type Db = Parameters<typeof importBookWithCover>[0];

export type IsbnLookup =
  // 找到了，已经写进公共目录。coverMissing 表示书进去了，只是封面没下到
  | { status: "found"; outcome: ImportOutcome; coverMissing: boolean }
  // 豆瓣没有收录这个 ISBN
  | { status: "not_found" }
  // 被豆瓣拦了，message 是一句说明
  | { status: "blocked"; message: string };

export type IsbnLookupOptions = LiveOptions;

/** 豆瓣按 ISBN 找书的地址，会跳到这本书的条目页。 */
export const isbnUrl = (isbn: string) => `${BOOK_ORIGIN}/isbn/${isbn}/`;

/**
 * 去豆瓣找这个 ISBN 对应的书，找到就导入公共目录。
 * 链接上的 ISBN 用在导入的条目上：条目页上写的可能是旧版的 10 位写法。
 */
export async function lookupBookByIsbn(
  db: Db,
  isbn: string,
  options: IsbnLookupOptions = {},
): Promise<IsbnLookup> {
  const page = await fetchDoubanPage(isbnUrl(isbn), options);
  if (page.status !== "ok") return page;

  const subjectId = subjectIdFromUrl(page.landed);
  // 打开的不是条目页，比如被带到了搜索页
  const book = subjectId ? parseSubjectPage(page.html, subjectId) : null;
  if (!subjectId || !book) return { status: "not_found" };

  const { outcome, coverMissing } = await importBookWithCover(
    db,
    { ...book, isbn: normalizeIsbn(isbn) ?? book.isbn },
    options,
  );
  return { status: "found", outcome, coverMissing };
}
