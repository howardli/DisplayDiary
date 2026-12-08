// 把一条豆瓣的书条目写进公共目录（importBook）：一个条目是一个作品、一个版本，一起新建、一起刷新（见 subjects.ts）。
// 目录里的书不归并：同一本书的几个条目就是几个作品。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import type { Database } from "../../../db/types.ts";
import { ISBN_SOURCE } from "../../core/isbn.ts";
import type { DoubanBook } from "../douban/book.ts";
import { toBookAttributes } from "../douban/book.ts";
import { ensureCover } from "./covers.ts";
import { findSubject, writeSubject } from "./subjects.ts";
import type { ImportOptions, ImportOutcome } from "./types.ts";

/** 一条豆瓣条目上读到的一切，记在外部编号的原始资料里：以后补字段、改了规则重算时用（见 catalog-rebuild.mts）。
 *  版本层的字段（作者、译者、ISBN、装帧、出版日期）在里面也有一份：书的原始资料和唱片一样是全的，重算时不用再去豆瓣。 */
function bookRaw(book: DoubanBook): Record<string, unknown> {
  return {
    title: book.title,
    author: book.author,
    translator: book.translator,
    publisher: book.publisher,
    publishDate: book.publishDate,
    isbn: book.isbn,
    binding: book.binding,
    rating: book.rating,
    votes: book.votes,
    subjectUrl: `https://book.douban.com/subject/${book.subjectId}/`,
    coverUrl: book.coverUrl,
    // 读过条目页的记上一笔：从榜单页上读到的那一点资料不拿去盖条目页上的
    page: book.fromSubject ? "subject" : undefined,
  };
}

/**
 * 把一条豆瓣条目写进公共目录。一个条目是一个作品、一个版本，没导过就一起新建，导过的刷新（见 subjects.ts 的 writeSubject）。
 * 从榜单页上读到的只有编号、书名和封面（没设 fromSubject）：导过的条目不拿它改，只补上缺的封面。
 * 读过条目页的（见 catalog:books -- --refresh、--subject，还有录入时贴链接），版本上的资料和原始资料按现在的页面换，
 * 作品的标题和作者也跟着换，ISBN 记到版本上。
 */
export async function importBook(
  db: Database,
  book: DoubanBook,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const stored = await findSubject(db, "douban", book.subjectId);
  if (stored && !book.fromSubject) {
    const cover = await ensureCover(db, stored.editionId, book.coverUrl, options);
    return {
      workId: stored.workId,
      editionId: stored.editionId,
      coverMediaId: cover.coverMediaId,
      coverAdded: cover.coverAdded,
      created: false,
      changed: false,
    };
  }
  const { work, edition } = toBookAttributes(book);
  return writeSubject(
    db,
    stored,
    {
      source: "douban",
      subjectId: book.subjectId,
      templateId: "book",
      title: book.title,
      work,
      popularity: book.votes,
      edition,
      raw: bookRaw(book),
      coverUrl: book.coverUrl,
      // 同一个 ISBN 偶尔会出现在两个条目上，比如套装和单册：先到先得
      editionIds: book.isbn ? [{ source: ISBN_SOURCE, externalId: book.isbn }] : [],
    },
    options,
  );
}
