// 把一条豆瓣的书条目写进公共目录（importBook）：一条条目是一个版本，归到同一本书的作品下，没有这样的作品就新建一个。
// 连同公共目录里同一本书的另一个版本怎么找（findPublicBookWork）、导过的版本怎么刷新、作品的作者怎么按名下的版本重算。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { editions, externalIds, works } from "../../../db/schema.ts";
import type { Database, Tx } from "../../../db/types.ts";
import type { Attributes } from "../../templates/validation.ts";
import { normalizeKey, samePerson } from "../../works/title-keys.ts";
import { adoptOwnThings, nothingAdopted } from "../adopt.ts";
import { bookAuthorOf, type BookEditionAuthor } from "../book-works.ts";
import { toBookAttributes, type DoubanBook } from "../douban/book.ts";
import { ensureCover, removeAdoptedCovers } from "./covers.ts";
import { findEdition, sameData } from "./lookup.ts";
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
 * 一个导过的书条目又读了一遍条目页：版本上的资料和原始资料换成现在的，一模一样就不动。只改公共目录里的版本，
 * 别人自己录的版本不归来源管。链接上的 ISBN 和条目页上写的不一样时（旧版的 10 位写法），那个也记上。
 * 交回资料是不是全一样。
 */
async function refreshBookEdition(
  tx: Tx,
  editionId: string,
  edition: Attributes,
  isbn: string | null,
  raw: Record<string, unknown>,
): Promise<boolean> {
  const [row] = await tx
    .select({
      rowId: externalIds.id,
      raw: externalIds.raw,
      attributes: editions.attributes,
      ownerId: editions.ownerSpaceId,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(and(eq(externalIds.source, "douban"), eq(externalIds.editionId, editionId)))
    .limit(1);
  if (!row) return true;
  const same = sameData(row.attributes, edition) && sameData(row.raw ?? {}, raw);
  if (!same && row.ownerId === null) {
    await tx.update(editions).set({ attributes: edition }).where(eq(editions.id, editionId));
    await tx.update(externalIds).set({ raw, fetchedAt: new Date() }).where(eq(externalIds.id, row.rowId));
  }
  // 同一个 ISBN 偶尔会出现在两个条目上，比如套装和单册，先到先得
  if (isbn) {
    await tx
      .insert(externalIds)
      .values({ source: "isbn", externalId: isbn, editionId })
      .onConflictDoNothing();
  }
  return same;
}

/**
 * 一个书的公共作品名下，各个公共版本自己的作者和评价人数，都从原始资料里来（见 BookEditionAuthor）。
 * 别人自己在这个作品下录的版本不算：它们的资料不来自豆瓣。算作品的作者用（见 bookAuthorOf）。
 */
export async function bookEditionAuthors(tx: Tx, workId: string): Promise<BookEditionAuthor[]> {
  const rows = await tx
    .select({ subjectId: externalIds.externalId, raw: externalIds.raw })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(
      and(
        eq(externalIds.source, "douban"),
        isNull(editions.ownerSpaceId),
        eq(editions.workId, workId),
      ),
    );
  return rows.map((row) => ({
    subjectId: row.subjectId,
    author: typeof row.raw.author === "string" && row.raw.author !== "" ? row.raw.author : null,
    votes: typeof row.raw.votes === "number" ? row.raw.votes : null,
  }));
}

/**
 * 书的作品的作者按名下的版本重算（见 bookAuthorOf），和原来记的写法不一样才换。只改公共目录里的作品，
 * 别人自己录的作品不归来源管。名下一个写了作者的版本都没有时不动。交回有没有改。
 */
export async function refreshBookAuthor(tx: Tx, workId: string): Promise<boolean> {
  const author = bookAuthorOf(await bookEditionAuthors(tx, workId));
  if (author === null) return false;
  const changed = await tx
    .update(works)
    // 参数要说明是文字：jsonb_build_object 里的参数，数据库自己认不出类型
    .set({ attributes: sql`${works.attributes} || jsonb_build_object('author', ${author}::text)` })
    .where(
      and(
        eq(works.id, workId),
        isNull(works.ownerSpaceId),
        sql`${works.attributes} ->> 'author' is distinct from ${author}`,
      ),
    )
    .returning({ id: works.id });
  return changed.length > 0;
}

/**
 * 公共目录里书名和作者都一样的那个作品，也就是同一本书的另一个版本。
 * 书名只差标点、空白的也算同一本（《2001：太空漫游》和《2001太空漫游》），按 normalizeKey 比；
 * 作者按 samePerson 比：只差国别标记的、一边只有英文名另一边英文名和中文名都写的（《最好的告别》的“Atul Gawande”
 * “[美] 阿图·葛文德（Atul Gawande）”）、后面多带了别的写法的，都是同一个人。
 * 作者不只看作品上记的那一个：名下各个版本自己的作者（原始资料里有的，见过 bookRaw）也算。
 * 同一本书的不同版本，作者常常一个只写了中文名、另一个两个都写，拿各个版本自己的作者比才对得上。
 * 只在公共目录里找，不去动别人自己录的作品。公共目录里的书一共两千个上下，每次整个读一遍。
 */
async function findPublicBookWork(
  tx: Tx,
  title: string,
  author: string | null,
): Promise<string | null> {
  // 没有作者就没法确认是同一本书
  if (!author) return null;
  const rows = await tx
    .select({
      id: works.id,
      title: works.title,
      author: sql<string | null>`${works.attributes} ->> 'author'`,
    })
    .from(works)
    .where(and(isNull(works.ownerSpaceId), eq(works.templateId, "book")));
  const titleKey = normalizeKey(title);
  const candidates = rows.filter((row) => normalizeKey(row.title) === titleKey);
  if (candidates.length === 0) return null;
  const own = await tx
    .select({ workId: editions.workId, author: sql<string | null>`${externalIds.raw} ->> 'author'` })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(
      and(
        eq(externalIds.source, "douban"),
        isNull(editions.ownerSpaceId),
        inArray(editions.workId, candidates.map((row) => row.id)),
        sql`${externalIds.raw} ? 'author'`,
      ),
    );
  return (
    candidates.find((row) =>
      [row.author, ...own.filter((edition) => edition.workId === row.id).map((edition) => edition.author)].some(
        (known) => known !== null && samePerson(known, author),
      ),
    )?.id ?? null
  );
}

/**
 * 把一条豆瓣条目写进公共目录。
 * 一个条目是一个版本，归到同一本书的作品下，没有这样的作品就新建一个。
 * 之前导过的：又读过一遍条目页的（fromSubject，见 catalog:books -- --refresh、--subject），版本上的资料和原始资料
 * 按现在的页面换（见 refreshBookEdition），作品的作者按名下的版本重算（见 bookAuthorOf），热度取大的；
 * 别的不动，只补上缺的封面。
 */
export async function importBook(
  db: Database,
  book: DoubanBook,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const existing = await findEdition(db, "douban", book.subjectId);
  if (existing && !book.fromSubject) {
    const cover = await ensureCover(db, existing.editionId, book.coverUrl, options);
    return {
      workId: existing.workId,
      editionId: existing.editionId,
      coverMediaId: cover.coverMediaId,
      coverAdded: cover.coverAdded,
      created: false,
    };
  }

  const { work, edition } = toBookAttributes(book);
  const raw = bookRaw(book);
  const { workId, editionId, created, changed, adopted } = await db.transaction(async (tx) => {
    if (existing) {
      const same = await refreshBookEdition(tx, existing.editionId, edition, book.isbn, raw);
      // 同一本书多读了一遍，热度取大的
      if (book.votes) {
        await tx
          .update(works)
          .set({ popularity: sql`greatest(coalesce(${works.popularity}, 0), ${book.votes})` })
          .where(eq(works.id, existing.workId));
      }
      // 作品的作者按名下的版本重算：条目页上现在的写法跟着进来
      const reauthored = await refreshBookAuthor(tx, existing.workId);
      return {
        workId: existing.workId,
        editionId: existing.editionId,
        created: false,
        changed: !same || reauthored,
        adopted: nothingAdopted(),
      };
    }
    let workId = await findPublicBookWork(tx, book.title, book.author);
    if (workId) {
      // 同一本书的另一个版本，热度取大的
      if (book.votes) {
        await tx
          .update(works)
          .set({ popularity: sql`greatest(coalesce(${works.popularity}, 0), ${book.votes})` })
          .where(eq(works.id, workId));
      }
    } else {
      const [created] = await tx
        .insert(works)
        .values({
          title: book.title,
          templateId: "book",
          attributes: work,
          popularity: book.votes,
        })
        .returning({ id: works.id });
      workId = created.id;
    }

    const [release] = await tx
      .insert(editions)
      .values({ workId, attributes: edition })
      .returning({ id: editions.id });

    // 同一个 ISBN 偶尔会出现在两个条目上，比如套装和单册，先到先得
    const ids: (typeof externalIds.$inferInsert)[] = [
      {
        source: "douban",
        externalId: book.subjectId,
        editionId: release.id,
        raw,
      },
    ];
    if (book.isbn) {
      ids.push({ source: "isbn", externalId: book.isbn, editionId: release.id });
    }
    await tx.insert(externalIds).values(ids).onConflictDoNothing();
    // 作品的作者按名下的版本重算：这个版本评价的人更多时，换成它的写法（版本写进去了才算得准）
    await refreshBookAuthor(tx, workId);
    // 目录里新收录了这本书（或者它的又一个版本）：各空间自己录的同一样东西并过来，见 adopt.ts
    const adopted = await adoptOwnThings(tx, workId);

    return { workId, editionId: release.id, created: true, changed: true, adopted };
  });

  // 认亲换掉的自己填的版本带着封面：文件在这里删。放在补封面之前，封面下失败也不留下没人引用的文件
  await removeAdoptedCovers(adopted);
  const cover = await ensureCover(db, editionId, book.coverUrl, options);
  return {
    workId,
    editionId,
    coverMediaId: cover.coverMediaId,
    coverAdded: cover.coverAdded,
    created,
    changed,
  };
}
