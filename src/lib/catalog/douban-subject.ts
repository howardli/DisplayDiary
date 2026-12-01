// 录入时贴来一个豆瓣的条目链接：打开条目页，读出来，写进公共目录。书和唱片都认。
// 目录里已经有这个条目、封面也在的，不用去问豆瓣。
// 取页面和下封面的规矩和导入脚本一样，写在 douban-live.ts 里；一次一个、被拦就停，在 src/lib/barcode/live.ts 里。
// 数据库连接由调用方传入，fetch 和写库的函数也可以换成假的，方便测试。

import { normalizeIsbn, parseSubjectPage } from "./douban.ts";
import { lookupBookByIsbn } from "./douban-isbn.ts";
import type { DoubanLink } from "./douban-link.ts";
import { parseMusicSubjectPage, toMusicWork } from "./douban-music.ts";
import {
  defaultEditionId,
  findCoverId,
  findEdition,
  findWork,
  importBook,
  type ImportOutcome,
} from "./store.ts";
import {
  BOOK_ORIGIN,
  MUSIC_ORIGIN,
  fetchDoubanPage,
  importBookWithCover,
  importWorkWithCover,
  type LiveOptions,
} from "./douban-live.ts";

// 和 scripts/lib/cli.mts 里 openDb 给回来的连接是同一个类型，这里只用到传进去这一步
type Db = Parameters<typeof importBook>[0];

export type LinkImport =
  // 公共目录里有它了。outcome.created 是这次才导进来的；coverMissing 表示只是封面没下到
  | { status: "found"; outcome: ImportOutcome; coverMissing: boolean }
  // 豆瓣上没有这个条目，或者它已经不在了
  | { status: "not_found" }
  // 被豆瓣拦了，message 是一句说明
  | { status: "blocked"; message: string };

export type LinkImportOptions = LiveOptions & {
  // 目录里有没有这个条目。平时查数据库，测试里换成假的
  findImportedImpl?: typeof findImportedByLink;
};

// 下封面那两个函数回答的“找到了”，加上 status 就是这里的
const found = ({ outcome, coverMissing }: { outcome: ImportOutcome; coverMissing: boolean }): LinkImport => ({
  status: "found",
  outcome,
  coverMissing,
});

/**
 * 公共目录里这个链接指向的版本，连同它的封面。
 * 还没有导过时是 null；导过但封面没下到的也是 null，让调用方再去一趟豆瓣，顺手把封面补上。
 */
export async function findImportedByLink(db: Db, link: DoubanLink): Promise<ImportOutcome | null> {
  if (link.kind === "music") {
    const work = await findWork(db, "douban-music", link.subjectId);
    if (!work) return null;
    // 目录里的唱片是带着默认版本存的，选的就是它
    const editionId = await defaultEditionId(db, work.workId);
    const coverMediaId = editionId ? await findCoverId(db, { workId: work.workId }) : null;
    return editionId && coverMediaId
      ? { workId: work.workId, editionId, coverMediaId, created: false, coverAdded: false }
      : null;
  }

  const edition =
    "isbn" in link
      ? await findEdition(db, "isbn", normalizeIsbn(link.isbn) ?? link.isbn)
      : await findEdition(db, "douban", link.subjectId);
  if (!edition) return null;
  const coverMediaId = await findCoverId(db, { editionId: edition.editionId });
  return coverMediaId ? { ...edition, coverMediaId, created: false, coverAdded: false } : null;
}

/**
 * 按一个豆瓣的条目链接收录：目录里已经有了就直接用，没有就去豆瓣打开条目页，读出来写进公共目录。
 * 书的条目是一个版本，归到同一本书的作品下；唱片是一个作品带着默认版本。
 */
export async function importByLink(
  db: Db,
  link: DoubanLink,
  { findImportedImpl = findImportedByLink, ...options }: LinkImportOptions = {},
): Promise<LinkImport> {
  const existing = await findImportedImpl(db, link);
  if (existing) return found({ outcome: existing, coverMissing: false });

  if (link.kind === "music") {
    const page = await fetchDoubanPage(`${MUSIC_ORIGIN}/subject/${link.subjectId}/`, options);
    if (page.status !== "ok") return page;
    const music = parseMusicSubjectPage(page.html, link.subjectId);
    if (!music) return { status: "not_found" };
    // 豆瓣的图不带 Referer 会拒绝
    return found(
      await importWorkWithCover(db, toMusicWork(music), {
        coverReferer: `${MUSIC_ORIGIN}/`,
        ...options,
      }),
    );
  }

  // 按 ISBN 给的链接和扫码查书走的是同一条路：它会跳到条目页
  if ("isbn" in link) return lookupBookByIsbn(db, link.isbn, options);

  const page = await fetchDoubanPage(`${BOOK_ORIGIN}/subject/${link.subjectId}/`, options);
  if (page.status !== "ok") return page;
  const book = parseSubjectPage(page.html, link.subjectId);
  if (!book) return { status: "not_found" };
  return found(
    await importBookWithCover(db, book, { coverReferer: `${BOOK_ORIGIN}/`, ...options }),
  );
}
