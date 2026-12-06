// 把外部资料写进公共目录：作品、版本、外部编号和封面。
// 数据库连接由调用方传入，脚本和以后的服务器接口都能用。只能在服务器端或脚本里使用。

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, sql, type SQL, type ExtractTablesWithRelations } from "drizzle-orm";
import type {
  PostgresJsDatabase,
  PostgresJsTransaction,
} from "drizzle-orm/postgres-js";
import {
  editions,
  externalIds,
  media,
  works,
  type Media,
} from "../../db/schema.ts";
import type * as schema from "../../db/schema.ts";
import type { BuiltInTemplateId } from "../templates/registry.ts";
import type { Attributes } from "../templates/validation.ts";
import { MAX_UPLOAD_BYTES } from "../images/config.ts";
import { imageFiles, processImage, storageKeys } from "../images/pipeline.ts";
import { getStorage, type Storage } from "../storage/index.ts";
import {
  normalizeKey,
  toBookAttributes,
  type DoubanBook,
} from "./douban.ts";
import { bookAuthorOf, type BookEditionAuthor } from "./book-works.ts";
import { samePerson } from "./title-keys.ts";
import type { DoubanMusic } from "./douban-music.ts";
import {
  albumWorkOf,
  joinsAlbum,
  releaseInfo,
  withEditionName,
  type AlbumWork,
  type ReleaseInfo,
} from "./music-albums.ts";
import { toMusicRelease } from "./douban-music.ts";
import { adoptOwnThings, nothingAdopted, type Adopted } from "./adopt.ts";
import { CATALOG_USER_AGENT } from "./user-agent.ts";

type Db = PostgresJsDatabase<typeof schema>;
// 事务里的那个连接。公共目录的写入都在事务里做，免得写到一半被打断
type Tx = PostgresJsTransaction<
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

/** 封面挂在版本上：封面是某一次发行的图，是版本层的资料，作品自己不存封面。 */

export interface ImportOutcome {
  workId: string;
  // 导进来的版本
  editionId: string;
  coverMediaId: string | null;
  // false 表示之前导过，这次只是补了缺的封面，或者什么都没动
  created: boolean;
  // true 表示这张封面是这次才下载的
  coverAdded: boolean;
  // 这张封面是换掉原来那张的。只有 importEdition 会换封面，别的导入没给就是没有
  replacedCover?: boolean;
  // 这一条这次有没有东西变了（资料变了、封面换了）。
  // importEdition、importMusic 和重读过的书（见 importBook）做“没变就不动”，别的导入每次都写，没给就当是变了
  changed?: boolean;
  // 这个版本这次挪到了另一个作品下。只有 importEdition 会挪，别的导入没给就是没有
  moved?: boolean;
  // 封面没弄成的原因：没下到（断线、超时），或者下到了却认不出这张图。null 是没这回事。
  // 资料照样写进去了，封面留着以后补：版本留在目录里、界面上显示无图，不算导入出错。
  // 只有 importEdition 这么做，别的导入封面出错照常抛出
  coverFailed?: string | null;
}

export interface ImportOptions {
  // 只写资料，不动封面
  skipCover?: boolean;
  // 下载封面时要带的 Referer，豆瓣的图不带它会拒绝
  coverReferer?: string;
  fetchImpl?: typeof fetch;
}

// ---------- 查 ----------

/** 这个外部编号指向的版本。 */
export async function findEdition(
  db: Db,
  source: string,
  externalId: string,
): Promise<{ workId: string; editionId: string } | null> {
  const [row] = await db
    .select({ workId: editions.workId, editionId: editions.id })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(and(eq(externalIds.source, source), eq(externalIds.externalId, externalId)))
    .limit(1);
  return row ?? null;
}

/** 这个外部编号指向的作品。 */
export async function findWork(
  db: Db,
  source: string,
  externalId: string,
): Promise<{ workId: string } | null> {
  const [row] = await db
    .select({ workId: externalIds.workId })
    .from(externalIds)
    .where(and(eq(externalIds.source, source), eq(externalIds.externalId, externalId)))
    .limit(1);
  return row?.workId ? { workId: row.workId } : null;
}

/** 一个版本现在的封面连同它的来源地址，没有时是 null。 */
export async function findCover(
  db: Db,
  editionId: string,
): Promise<{ id: string; sourceUrl: string | null } | null> {
  const [row] = await db
    .select({ id: media.id, sourceUrl: media.sourceUrl })
    .from(media)
    .where(eq(media.editionId, editionId))
    .limit(1);
  return row ?? null;
}

/** 一个版本现在的封面，没有时是 null。 */
export async function findCoverId(db: Db, editionId: string): Promise<string | null> {
  return (await findCover(db, editionId))?.id ?? null;
}

// 对象里值不是 undefined 的键。undefined 存不进数据库，比的时候也不算
const storedKeys = (value: Record<string, unknown>) =>
  Object.keys(value).filter((key) => value[key] !== undefined);

/**
 * 两份资料是不是一模一样。对象不看键的先后（数据库存过一遍后顺序会变），数组要看。
 * 值是 undefined 的键当作没有：它们存不进数据库，要比的是存进去的样子。
 */
export function sameData(mine: unknown, theirs: unknown): boolean {
  if (mine === theirs) return true;
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    return mine.length === theirs.length && mine.every((item, index) => sameData(item, theirs[index]));
  }
  if (mine && theirs && typeof mine === "object" && typeof theirs === "object") {
    const left = mine as Record<string, unknown>;
    const right = theirs as Record<string, unknown>;
    const keys = storedKeys(left);
    return (
      keys.length === storedKeys(right).length &&
      keys.every((key) => Object.hasOwn(right, key) && sameData(left[key], right[key]))
    );
  }
  return false;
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

// ---------- 封面 ----------

/**
 * 图片服务器拒绝了这张封面（403 或 418）。
 * 这两个状态码是它防盗链、限流量时给的，不是这张图不存在；多半是下得太多，它开始限制了。
 */
export class CoverRefusedError extends Error {}

/**
 * 下载一张封面。图不存在、打不开或者太大时返回 null，网络错误照常抛出。
 * 服务器一报大小就超过上限的，不等它传完，内容都不下。
 * 被图片服务器拒绝时抛出 CoverRefusedError，调用方好停下来，别一张接一张地再去要。
 */
export async function downloadCover(
  url: string,
  { coverReferer, fetchImpl = fetch }: ImportOptions = {},
): Promise<Buffer | null> {
  const response = await fetchImpl(url, {
    headers: {
      "User-Agent": CATALOG_USER_AGENT,
      ...(coverReferer ? { Referer: coverReferer } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 403 || response.status === 418) {
    throw new CoverRefusedError(`图片服务器拒绝了封面（${response.status}）：${url}`);
  }
  if (!response.ok) return null;
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const data = Buffer.from(await response.arrayBuffer());
  return data.byteLength <= MAX_UPLOAD_BYTES && data.byteLength > 0 ? data : null;
}

/**
 * 把一张下载好的封面存成封面的记录，换掉原来的。
 * 做法和上传接口一样：先生成图片、写文件，最后才写数据库记录。
 * 目录里的封面只留中图和缩略图（见 src/lib/images/pipeline.ts 的 keepOriginal）：
 * 来源上的图多半比中图还小，原图占八成空间，界面上却只看中图和缩略图。
 * “原图”一栏指向中图，取原图的地址照样打得开，只是交出来的是中图。
 */
export async function storeCover(
  db: Db,
  editionId: string,
  input: Buffer,
  sourceUrl: string,
): Promise<Media> {
  const image = await processImage(input, { keepOriginal: false });
  const id = randomUUID();
  const keys = storageKeys(id, image);
  const storage = getStorage();
  await Promise.all(
    imageFiles(keys, image).map(([key, data]) => storage.put(key, data)),
  );

  const { row, stale } = await db.transaction(async (tx) => {
    const stale = await tx.delete(media).where(eq(media.editionId, editionId)).returning({
      id: media.id,
      originalKey: media.originalKey,
      mediumKey: media.mediumKey,
      thumbKey: media.thumbKey,
    });
    const [row] = await tx
      .insert(media)
      .values({
        id,
        editionId,
        width: image.width,
        height: image.height,
        originalKey: keys.original,
        originalMime: image.variants.original.mime,
        mediumKey: keys.medium,
        thumbKey: keys.thumb,
        bytes: image.variants.original.data.length,
        sourceUrl,
      })
      .returning();
    return { row, stale };
  });
  await removeFiles(storage, stale);
  return row;
}

/** 被换下来的封面的文件。记录删掉之后才轮到它们。 */
async function removeFiles(
  storage: Storage,
  rows: { id: string; originalKey: string; mediumKey: string; thumbKey: string }[],
): Promise<void> {
  // 原图和中图可能是同一个文件，按路径去重
  const keys = [
    ...new Set(rows.flatMap((row) => [row.originalKey, row.mediumKey, row.thumbKey])),
  ];
  const results = await Promise.allSettled(keys.map((key) => storage.delete(key)));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`删除旧的封面文件失败：${keys[index]}`, result.reason);
    }
  });
}

/**
 * 导入时认了亲（见 adopt.ts）：换成目录版本的自己填的版本带着封面，记录已经在事务里删掉了，
 * 文件等提交之后再删。没有要删的就不去碰存储
 */
async function removeAdoptedCovers(adopted: Adopted): Promise<void> {
  if (adopted.doomed.length > 0) await removeFiles(getStorage(), adopted.doomed);
}

/**
 * 封面没有就补一张。下载或处理失败不算导入失败，交给调用方记一条警告。
 * replaceChanged：来源上的图换了（地址和当初下载的那张不一样）就重新下载，换掉原来的。
 * 豆瓣的封面地址会变来变去，它的图片服务器又限流量，所以书的导入不开这个。
 * 录入时现场收录（按 ISBN、贴链接）也用它：资料先写进去，封面另外下。
 */
export async function ensureCover(
  db: Db,
  editionId: string,
  coverUrl: string | null,
  options: ImportOptions,
  replaceChanged = false,
): Promise<Pick<ImportOutcome, "coverMediaId" | "coverAdded" | "replacedCover">> {
  const kept = (coverMediaId: string | null) => ({ coverMediaId, coverAdded: false });
  if (options.skipCover || !coverUrl) return kept(null);
  const current = await findCover(db, editionId);
  // 已经有封面，而且不用管它换没换：不动
  if (current && !(replaceChanged && current.sourceUrl !== coverUrl)) return kept(current.id);
  const data = await downloadCover(coverUrl, options);
  // 新的没下到：原来有的话留着原来的
  if (!data) return kept(current?.id ?? null);
  const row = await storeCover(db, editionId, data, coverUrl);
  return { coverMediaId: row.id, coverAdded: true, replacedCover: current !== null };
}

// ---------- 写 ----------

/**
 * 作品的标题变了、或者版本挪到了别的作品下：藏品指着的是版本，它的展示标题等于作品标题，跟着换成这个作品现在的标题。
 * 还挂在别的作品下的版本不归这个作品管，不动。
 */
async function retitleItems(tx: Tx, workId: string, title: string): Promise<void> {
  await tx.execute(
    sql`update items set title = ${title}
        where title <> ${title}
          and edition_id in (select id from editions where work_id = ${workId})`,
  );
}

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
 * 把一条豆瓣条目写进公共目录。
 * 一个条目是一个版本，归到同一本书的作品下，没有这样的作品就新建一个。
 * 之前导过的：又读过一遍条目页的（fromSubject，见 catalog:books -- --refresh、--subject），版本上的资料和原始资料
 * 按现在的页面换（见 refreshBookEdition），作品的作者按名下的版本重算（见 bookAuthorOf），热度取大的；
 * 别的不动，只补上缺的封面。
 */
export async function importBook(
  db: Db,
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

/**
 * 一个作品名下从豆瓣导进来的唱片版本（公共目录里的），连同它现在存着的版本层资料和归专辑要用的几项（见 releaseInfo）。
 * 别人自己在这个作品下录的版本不算：它们的资料不来自豆瓣。
 */
async function albumEditions(
  tx: Tx,
  where: SQL,
): Promise<(ReleaseInfo & { editionId: string; workId: string; attributes: Record<string, unknown> })[]> {
  const rows = await tx
    .select({
      editionId: editions.id,
      workId: editions.workId,
      attributes: editions.attributes,
      subjectId: externalIds.externalId,
      // 曲目和简介很长，归专辑用不着，不取
      raw: sql<Record<string, unknown>>`${externalIds.raw} - 'tracks' - 'summary'`,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(and(eq(externalIds.source, "douban-music"), isNull(editions.ownerSpaceId), where));
  return rows.map((row) => ({
    editionId: row.editionId,
    workId: row.workId,
    attributes: row.attributes,
    ...releaseInfo(row.subjectId, row.raw),
  }));
}

/**
 * 一个新的条目该归到哪张专辑的作品下，找不到时是 null。
 * 豆瓣给了专辑编号、目录里已经有这张专辑的，就是它（编号记在作品上，来源 douban-album）。
 * 再按标题和表演者在公共目录的唱片作品里找候选，候选名下有一个版本和这张是同一张专辑的，就归到它下面（见 joinsAlbum）。
 * 只在公共目录里找，不去动别人自己录的作品。公共目录里的唱片作品不到一万个，每次整个读一遍。
 */
async function findAlbumWork(tx: Tx, release: ReleaseInfo): Promise<string | null> {
  if (release.albumId) {
    const known = await findWork(tx, "douban-album", release.albumId);
    if (known) return known.workId;
  }
  // 没有表演者就没法按规矩确认是同一张专辑
  if (!release.artist) return null;
  const titleKey = normalizeKey(release.title);
  const rows = await tx
    .select({
      id: works.id,
      title: works.title,
      artist: sql<string | null>`${works.attributes} ->> 'artist'`,
    })
    .from(works)
    .where(and(isNull(works.ownerSpaceId), eq(works.templateId, "music")));
  // 表演者按 samePerson 比，写法可以不一样（见 title-keys.ts）
  const candidates = rows
    .filter((row) => normalizeKey(row.title) === titleKey && samePerson(row.artist, release.artist))
    .map((row) => row.id);
  if (candidates.length === 0) return null;
  const siblings = await albumEditions(tx, inArray(editions.workId, candidates));
  return (
    candidates.find((workId) => joinsAlbum(release, siblings.filter((sibling) => sibling.workId === workId))) ??
    null
  );
}

/**
 * 豆瓣的专辑编号记在作品上。同一个编号只能记在一个作品上：已经有别的作品记着时不重复记，
 * 那是同一张专辑分在了两个作品下，留给重算去并（见 catalog-rebuild.mts）。
 */
async function rememberAlbumId(tx: Tx, workId: string, albumId: string | null): Promise<void> {
  if (!albumId) return;
  await tx
    .insert(externalIds)
    .values({ source: "douban-album", externalId: albumId, workId, raw: {} })
    .onConflictDoNothing();
}

/** 新建一张专辑的作品。 */
async function createAlbumWork(tx: Tx, work: AlbumWork): Promise<string> {
  const [created] = await tx
    .insert(works)
    .values({
      title: work.title,
      templateId: "music",
      attributes: work.attributes,
      popularity: work.popularity,
    })
    .returning({ id: works.id });
  await rememberAlbumId(tx, created.id, work.albumId);
  return created.id;
}

/**
 * 按名下的版本重算一张专辑的作品：标题、艺术家、专辑类型和流派跟着评价人数最多的那个版本，首发年份取最早的，热度取最大的，
 * 豆瓣的专辑编号记到作品上，别名按版本的标题、又名算（见 albumWorkOf，唱片不挑中文名）。标题变了，藏品跟着改：藏品的展示标题等于作品标题。
 * 名下每个版本的“版本名”也按作品的标题算（见 editionNameOf）：标题变了，或者哪个版本是刚导进来的，就重算。
 * 人工核对过的名字不动。交回有没有东西变了。
 */
async function refreshAlbumWork(tx: Tx, workId: string): Promise<boolean> {
  const siblings = await albumEditions(tx, eq(editions.workId, workId));
  if (siblings.length === 0) return false;
  const next = albumWorkOf(siblings);
  const [work] = await tx
    .select({
      title: works.title,
      attributes: works.attributes,
      popularity: works.popularity,
      chineseName: works.chineseName,
      aliases: works.aliases,
      checkedAt: works.aliasesCheckedAt,
    })
    .from(works)
    .where(eq(works.id, workId))
    .limit(1);
  if (!work) return false;
  const changed =
    work.title !== next.title ||
    work.popularity !== next.popularity ||
    !sameData(work.attributes, next.attributes);
  // 名字是算出来的，不是人工核对过的才写
  const names =
    work.checkedAt === null &&
    (work.chineseName !== next.chineseName || !sameData(work.aliases, next.aliases));
  if (changed || names) {
    await tx
      .update(works)
      .set({
        title: next.title,
        attributes: next.attributes,
        popularity: next.popularity,
        ...(names ? { chineseName: next.chineseName, aliases: next.aliases } : {}),
      })
      .where(eq(works.id, workId));
  }
  if (work.title !== next.title) await retitleItems(tx, workId, next.title);
  let renamed = false;
  for (const sibling of siblings) {
    const attributes = withEditionName(sibling.attributes, sibling.title, next.title);
    if (sameData(sibling.attributes, attributes)) continue;
    renamed = true;
    await tx.update(editions).set({ attributes }).where(eq(editions.id, sibling.editionId));
  }
  await rememberAlbumId(tx, workId, next.albumId);
  return changed || names || renamed;
}

/**
 * 把一条豆瓣唱片的条目写进公共目录。一个条目是一个版本，归到同一张专辑的作品下（怎么算同一张见 music-albums.ts），
 * 目录里还没有这样的作品就新建一个。写法和书一样（见 importBook）。
 * 之前导过的更新版本上的资料和原始资料，再按名下的版本把作品重算一遍（见 refreshAlbumWork）；资料和库里的一模一样就不动。
 * 版本名按作品的标题算（见 editionNameOf）：条目的标题和作品的不一样时，记下条目自己的标题。
 * 封面挂在版本上，有了就不动。作品自己不存封面：界面上给它显示的图取它最早的那个有封面的版本。
 * 入了库就不删：只写、只改。
 */
export async function importMusic(
  db: Db,
  music: DoubanMusic,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const release = toMusicRelease(music);
  const { workId, editionId, created, changed, adopted } = await db.transaction(async (tx) => {
    // 这个条目导过没有
    const [existing] = await tx
      .select({
        id: externalIds.id,
        editionId: externalIds.editionId,
        raw: externalIds.raw,
        attributes: editions.attributes,
        workId: editions.workId,
        workTitle: works.title,
      })
      .from(externalIds)
      .innerJoin(editions, eq(externalIds.editionId, editions.id))
      .innerJoin(works, eq(editions.workId, works.id))
      .where(
        and(
          eq(externalIds.source, "douban-music"),
          eq(externalIds.externalId, music.subjectId),
        ),
      )
      .limit(1);
    if (existing?.editionId) {
      const raw = release.mergeRaw(existing.raw ?? {});
      // 版本名按作品现在的标题算；作品的标题这次变了的话，下面 refreshAlbumWork 会连名下别的版本一起重算
      const attributes = withEditionName(release.attributes, raw.title, existing.workTitle);
      const same = sameData(existing.attributes, attributes) && sameData(existing.raw ?? {}, raw);
      if (!same) {
        // 只改公共目录里的版本：别人自己录的版本不归来源管
        await tx
          .update(editions)
          .set({ attributes })
          .where(and(eq(editions.id, existing.editionId), isNull(editions.ownerSpaceId)));
        await tx
          .update(externalIds)
          .set({ raw, fetchedAt: new Date() })
          .where(eq(externalIds.id, existing.id));
      }
      const workChanged = await refreshAlbumWork(tx, existing.workId);
      return {
        workId: existing.workId,
        editionId: existing.editionId,
        created: false,
        changed: !same || workChanged,
        adopted: nothingAdopted(),
      };
    }

    const info = releaseInfo(music.subjectId, release.raw);
    const workId =
      (await findAlbumWork(tx, info)) ?? (await createAlbumWork(tx, albumWorkOf([info])));
    const [edition] = await tx
      .insert(editions)
      .values({ workId, attributes: release.attributes })
      .returning({ id: editions.id });
    await tx
      .insert(externalIds)
      .values({
        source: "douban-music",
        externalId: music.subjectId,
        editionId: edition.id,
        raw: release.raw,
      })
      .onConflictDoNothing();
    // 同一张专辑又多了一个版本：标题、艺术家、热度按名下的版本重算，豆瓣的专辑编号记到作品上
    await refreshAlbumWork(tx, workId);
    // 目录里新收录了这张唱片（或者它的又一个版本）：各空间自己录的同一样东西并过来，见 adopt.ts
    const adopted = await adoptOwnThings(tx, workId);
    return { workId, editionId: edition.id, created: true, changed: true, adopted };
  });

  // 认亲换掉的自己填的版本带着封面：文件在这里删。放在补封面之前，封面下失败也不留下没人引用的文件
  await removeAdoptedCovers(adopted);
  const cover = await ensureCover(db, editionId, music.coverUrl, options);
  return { workId, editionId, coverMediaId: cover.coverMediaId, coverAdded: cover.coverAdded, created, changed };
}

/** 准备写进公共目录的一个版本，连同它属于的作品。 */
export interface CatalogEditionInput {
  source: string;
  externalId: string;
  attributes: Attributes;
  coverUrl: string | null;
  raw: Record<string, unknown>;
  // 这个版本属于的作品，在同一个来源里的编号。目录里还没有这个作品时就新建
  workExternalId: string;
  work: {
    // 作品按哪个自带的模板记
    templateId: BuiltInTemplateId;
    title: string;
    attributes: Attributes;
    popularity: number | null;
    raw: Record<string, unknown>;
  };
}

/**
 * 把一个外部来源的版本写进公共目录，归到它的作品下。
 * 作品按 workExternalId 认，版本按 externalId 认。之前导过的，资料和库里的一模一样就不动，变了才写回去；
 * 封面也是：来源上还是原来那张就不动，换了图才重新下载（新的没下到就留着原来的）。封面只挂在版本上。
 * 来源把条目改了名字的：版本挪到该在的那个作品下，作品的标题跟着来源改，指着这些版本的藏品的标题一起换（见 retitleItems）。
 * 一个游戏在各个平台、各个地区的版本就是这么导进来的，见 src/lib/catalog/launchbox.ts。
 * 作品的中文名和别名不归来源管：来源的数据里没有它，这里新建时不写、更新时不碰（见 catalog:aliases --apply）。
 * 入了库就不删：只写、只改。
 */
export async function importEdition(
  db: Db,
  input: CatalogEditionInput,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const { workId, editionId, created, changed, moved, adopted } = await db.transaction(async (tx) => {
    // 作品：导过就和手里的比一比，不一样才写；没导过就新建
    const [known] = await tx
      .select({ id: externalIds.id, workId: externalIds.workId, raw: externalIds.raw })
      .from(externalIds)
      .where(
        and(
          eq(externalIds.source, input.source),
          eq(externalIds.externalId, input.workExternalId),
        ),
      )
      .limit(1);
    let workId = known?.workId ?? null;
    let workChanged = true;
    if (workId) {
      const [work] = await tx
        .select({
          title: works.title,
          attributes: works.attributes,
          popularity: works.popularity,
        })
        .from(works)
        .where(eq(works.id, workId))
        .limit(1);
      workChanged =
        !work ||
        work.title !== input.work.title ||
        work.popularity !== input.work.popularity ||
        !sameData(work.attributes, input.work.attributes) ||
        !sameData(known.raw ?? {}, input.work.raw);
      if (workChanged) {
        await tx
          .update(works)
          .set({
            title: input.work.title,
            attributes: input.work.attributes,
            popularity: input.work.popularity,
          })
          .where(eq(works.id, workId));
        await tx
          .update(externalIds)
          .set({ raw: input.work.raw, fetchedAt: new Date() })
          .where(eq(externalIds.id, known.id));
      }
      // 作品改了名（多半是来源改了条目的名字，或者各平台的拼法里写得最多的换了）：名下藏品的标题跟着换
      if (workChanged) await retitleItems(tx, workId!, input.work.title);
    } else {
      const [work] = await tx
        .insert(works)
        .values({
          title: input.work.title,
          templateId: input.work.templateId,
          attributes: input.work.attributes,
          popularity: input.work.popularity,
        })
        .returning({ id: works.id });
      workId = work.id;
      await tx
        .insert(externalIds)
        .values({
          source: input.source,
          externalId: input.workExternalId,
          workId,
          raw: input.work.raw,
        })
        .onConflictDoNothing();
    }

    // 版本：规矩同上
    const [existing] = await tx
      .select({
        id: externalIds.id,
        editionId: externalIds.editionId,
        raw: externalIds.raw,
        attributes: editions.attributes,
        workId: editions.workId,
      })
      .from(externalIds)
      .innerJoin(editions, eq(externalIds.editionId, editions.id))
      .where(
        and(
          eq(externalIds.source, input.source),
          eq(externalIds.externalId, input.externalId),
        ),
      )
      .limit(1);
    if (existing?.editionId) {
      // 来源把这个条目归到了另一个作品下（多半是改了名字）：挪过去。藏品指着的是版本，跟着走，标题也换成新作品的
      const moved = existing.workId !== workId;
      if (moved) {
        await tx
          .update(editions)
          .set({ workId })
          .where(eq(editions.id, existing.editionId));
        await carryOverNames(tx, existing.workId, workId);
        await retitleItems(tx, workId, input.work.title);
      }
      const same =
        sameData(existing.attributes, input.attributes) && sameData(existing.raw ?? {}, input.raw);
      if (!same) {
        await tx
          .update(editions)
          .set({ attributes: input.attributes })
          .where(eq(editions.id, existing.editionId));
        await tx
          .update(externalIds)
          .set({ raw: input.raw, fetchedAt: new Date() })
          .where(eq(externalIds.id, existing.id));
      }
      return {
        workId,
        editionId: existing.editionId,
        created: false,
        changed: workChanged || !same || moved,
        moved,
        adopted: nothingAdopted(),
      };
    }
    const [edition] = await tx
      .insert(editions)
      .values({ workId, attributes: input.attributes })
      .returning({ id: editions.id });
    await tx
      .insert(externalIds)
      .values({
        source: input.source,
        externalId: input.externalId,
        editionId: edition.id,
        raw: input.raw,
      })
      .onConflictDoNothing();
    // 目录里新收录了这个游戏（或者它在又一个平台上的版本）：各空间自己录的同一样东西并过来，见 adopt.ts
    const adopted = await adoptOwnThings(tx, workId);
    return { workId, editionId: edition.id, created: true, changed: true, moved: false, adopted };
  });

  // 认亲换掉的自己填的版本带着封面：文件在这里删。放在补封面之前，封面下失败也不留下没人引用的文件
  await removeAdoptedCovers(adopted);

  // 没弄成也不算这一条出错（见 ensureCoverSoftly）：资料已经写进去了，封面留着以后补。
  // 排头那个版本的图没下到时，界面上给这个作品显示的图取它别的有封面的版本，不用另外补
  const cover = await ensureCoverSoftly(db, editionId, input.coverUrl, options, true);
  return {
    workId,
    editionId,
    coverMediaId: cover.coverMediaId,
    coverAdded: cover.coverAdded,
    replacedCover: cover.replacedCover,
    coverFailed: cover.coverFailed,
    created,
    changed: created || changed || cover.coverAdded,
    moved,
  };
}

/**
 * 补一张封面，没弄成也不抛出，交回原因（coverFailed）：没下到（断线、超时）、下到了却认不出这张图，都算。
 * 资料已经写进库里了，一张图不该让这一条导入算出错：版本留在目录里、界面上显示无图，下次再补（见 importEdition）。
 * 换图没换成的，原来那张还在。被图片服务器拒绝的照常抛出（CoverRefusedError），调用方要停下来，别一张接一张地再去要。
 */
async function ensureCoverSoftly(
  db: Db,
  editionId: string,
  coverUrl: string | null,
  options: ImportOptions,
  replaceChanged: boolean,
): Promise<Pick<ImportOutcome, "coverMediaId" | "coverAdded" | "replacedCover" | "coverFailed">> {
  try {
    const cover = await ensureCover(db, editionId, coverUrl, options, replaceChanged);
    return { ...cover, coverFailed: null };
  } catch (error) {
    if (error instanceof CoverRefusedError) throw error;
    return {
      coverMediaId: await findCoverId(db, editionId),
      coverAdded: false,
      replacedCover: false,
      coverFailed: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 版本挪到了另一个作品下之后，把旧作品的中文名、别名连同核对的那一笔也挪过去（见 importEdition）。
 * 只在新作品还没核对过时挪：它自己核对过了，名字就是它自己的，不覆盖。旧作品有中文名、有别名的就带过去，没有的话新作品自己的留着。
 * 旧作品腾空了要删掉（见 removeEmptyWorks），不挪的话这些就跟着丢了：它们不在来源的数据里，同步补不回来。
 */
async function carryOverNames(tx: Tx, fromWorkId: string, toWorkId: string): Promise<void> {
  const columns = {
    chineseName: works.chineseName,
    aliases: works.aliases,
    checkedAt: works.aliasesCheckedAt,
  };
  const [from] = await tx.select(columns).from(works).where(eq(works.id, fromWorkId)).limit(1);
  const [to] = await tx.select(columns).from(works).where(eq(works.id, toWorkId)).limit(1);
  if (!from || !to || to.checkedAt !== null) return;
  // 旧作品中文名、别名都没有，也没核对过：没什么可挪的
  if (from.chineseName === null && from.aliases.length === 0 && from.checkedAt === null) return;
  await tx
    .update(works)
    .set({
      chineseName: from.chineseName ?? to.chineseName,
      aliases: from.aliases.length > 0 ? from.aliases : to.aliases,
      aliasesCheckedAt: from.checkedAt ?? new Date(),
    })
    .where(eq(works.id, toWorkId));
}

/**
 * 把这个来源里一个版本都不剩的作品从公共目录删掉（外部编号跟着级联删掉），交回删了几个。
 * 有作品就有版本，这样的作品是版本挪走了剩下的：来源把条目改了名字，一组条目并到了另一个作品下
 * （见 launchbox-sync.ts 的 resolveWorks）。这是导入和同步唯一会删作品的地方：
 * 游戏本身没丢，在新的名字下，旧作品的中文名、别名和核对的那一笔挪版本时已经带过去了（见 carryOverNames）。
 * 自己在这个作品下录的版本也算数，还有就不删。
 */
export async function removeEmptyWorks(db: Db, source: string): Promise<number> {
  const empty = await db
    .select({ id: works.id })
    .from(works)
    .innerJoin(externalIds, and(eq(externalIds.workId, works.id), eq(externalIds.source, source)))
    .where(sql`not exists (select 1 from ${editions} where ${editions.workId} = ${works.id})`);
  if (empty.length === 0) return 0;
  await db.delete(works).where(inArray(works.id, empty.map((row) => row.id)));
  return empty.length;
}

/** 目录里一个作品现在存着的资料。中文名、别名和核对的那一笔不在这里：它们不归来源管，比对不看（见 importEdition）。 */
export interface ImportedWork {
  id: string;
  title: string;
  attributes: Record<string, unknown>;
  popularity: number | null;
  raw: Record<string, unknown>;
}

/** 目录里一个版本现在存着的资料。 */
export interface ImportedEdition {
  id: string;
  attributes: Record<string, unknown>;
  raw: Record<string, unknown>;
  // 它现在挂在哪个作品下：那个作品的外部编号。作品没有这个来源的编号时是 null
  workExternalId: string | null;
}

/**
 * 从某个来源导进来的东西，换了一份数据之后在内存里比对用（见 src/lib/catalog/launchbox-sync.ts）：
 * 每个版本的外部编号和它现在挂在哪个作品下、每个作品和版本现在存着的资料，
 * 以及每个版本现在的封面是从哪个地址下来的（按库里的编号，没有封面的不在里面）。
 */
export interface ImportedState {
  editionIds: string[];
  works: Map<string, ImportedWork>;
  editions: Map<string, ImportedEdition>;
  coverUrls: Map<string, string | null>;
}

export async function importedState(db: Db, source: string): Promise<ImportedState> {
  const workRows = await db
    .select({
      externalId: externalIds.externalId,
      id: works.id,
      title: works.title,
      attributes: works.attributes,
      popularity: works.popularity,
      raw: externalIds.raw,
    })
    .from(externalIds)
    .innerJoin(works, eq(externalIds.workId, works.id))
    .where(eq(externalIds.source, source));
  const editionRows = await db
    .select({
      externalId: externalIds.externalId,
      id: editions.id,
      attributes: editions.attributes,
      raw: externalIds.raw,
      workExternalId: sql<string | null>`(
        select ${externalIds.externalId} from ${externalIds}
        where ${externalIds.workId} = ${editions.workId} and ${externalIds.source} = ${source}
        limit 1
      )`,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(eq(externalIds.source, source));
  // 公共目录里的封面：不归任何空间，挂在版本上
  const coverRows = await db
    .select({ editionId: media.editionId, sourceUrl: media.sourceUrl })
    .from(media)
    .where(and(isNull(media.spaceId), isNotNull(media.editionId)));

  const state: ImportedState = {
    editionIds: [],
    works: new Map(),
    editions: new Map(),
    coverUrls: new Map(),
  };
  for (const { externalId, ...work } of workRows) {
    state.works.set(externalId, work);
  }
  for (const { externalId, ...edition } of editionRows) {
    state.editionIds.push(externalId);
    state.editions.set(externalId, edition);
  }
  for (const row of coverRows) {
    if (row.editionId) state.coverUrls.set(row.editionId, row.sourceUrl);
  }
  return state;
}

/**
 * 只刷作品的热度（联想排序用的那个数）。同步时只有评分变了的作品走这里，不算“变了”，别的一个字不动。
 * ratings：作品的外部编号 → 新的热度。
 */
export async function refreshPopularity(
  db: Db,
  source: string,
  ratings: ReadonlyMap<string, number | null>,
): Promise<void> {
  // 一条语句里的参数不能太多，分批来
  const batch = 5000;
  const entries = [...ratings];
  for (let start = 0; start < entries.length; start += batch) {
    const slice = entries.slice(start, start + batch);
    const wanted = new Map(slice);
    const rows = await db
      .select({ id: works.id, externalId: externalIds.externalId })
      .from(externalIds)
      .innerJoin(works, eq(externalIds.workId, works.id))
      .where(and(eq(externalIds.source, source), inArray(externalIds.externalId, [...wanted.keys()])));
    const changes = rows.flatMap((row) => {
      const popularity = wanted.get(row.externalId);
      return popularity === undefined ? [] : [{ id: row.id, popularity }];
    });
    if (changes.length === 0) continue;
    // 一条语句刷完；不经过 drizzle 的 set，更新时间不动
    await db.execute(
      sql`update works set popularity = v.popularity
          from jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) as v(id uuid, popularity int)
          where works.id = v.id`,
    );
  }
}
