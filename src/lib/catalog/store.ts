// 把外部资料写进公共目录：作品、版本、外部编号和封面。
// 数据库连接由调用方传入，脚本和以后的服务器接口都能用。只能在服务器端或脚本里使用。

import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql, type ExtractTablesWithRelations } from "drizzle-orm";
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
import { MAX_UPLOAD_BYTES } from "../images/config.ts";
import { processImage, storageKeys } from "../images/pipeline.ts";
import { getStorage, type Storage } from "../storage/index.ts";
import { normalizeKey, toBookAttributes, type DoubanBook } from "./douban.ts";
import type { CatalogWorkInput } from "./igdb.ts";
import { CATALOG_USER_AGENT } from "./user-agent.ts";

type Db = PostgresJsDatabase<typeof schema>;
// 事务里的那个连接。公共目录的写入都在事务里做，免得写到一半被打断
type Tx = PostgresJsTransaction<
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

/** 封面挂在谁身上：一个作品，或者一个版本。 */
export type CoverOwner = { workId: string } | { editionId: string };

export interface ImportOutcome {
  workId: string;
  editionId: string | null;
  coverMediaId: string | null;
  // false 表示之前导过，这次只是补了缺的封面，或者什么都没动
  created: boolean;
  // true 表示这张封面是这次才下载的
  coverAdded: boolean;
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

/** 一个作品或版本现在的封面，没有时是 null。 */
export async function findCoverId(db: Db, owner: CoverOwner): Promise<string | null> {
  const ownerWhere =
    "workId" in owner ? eq(media.workId, owner.workId) : eq(media.editionId, owner.editionId);
  const [row] = await db
    .select({ id: media.id })
    .from(media)
    .where(ownerWhere)
    .limit(1);
  return row?.id ?? null;
}

/**
 * 公共目录里书名和作者都一样的那个作品，也就是同一本书的另一个版本。
 * 只在公共目录里找，不去动别人自己录的作品。
 */
async function findPublicBookWork(
  tx: Tx,
  title: string,
  author: string | null,
): Promise<string | null> {
  // 没有作者就没法确认是同一本书
  if (!author) return null;
  const rows = await tx
    .select({ id: works.id, author: sql<string | null>`${works.attributes} ->> 'author'` })
    .from(works)
    .where(and(isNull(works.ownerSpaceId), eq(works.category, "book"), eq(works.title, title)));
  const key = normalizeKey(author);
  return rows.find((row) => normalizeKey(row.author) === key)?.id ?? null;
}

// ---------- 封面 ----------

/**
 * 图片服务器拒绝了这张封面（403 或 418）。
 * 这两个状态码是它防盗链、限流量时给的，不是这张图不存在；多半是下得太多，它开始限制了。
 */
export class CoverRefusedError extends Error {}

/**
 * 下载一张封面。图不存在、打不开或者太大时返回 null，网络错误照常抛出。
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
  const data = Buffer.from(await response.arrayBuffer());
  return data.byteLength <= MAX_UPLOAD_BYTES && data.byteLength > 0 ? data : null;
}

/**
 * 把一张下载好的图存成封面，换掉原来的。
 * 做法和上传接口一样：先生成三档、写文件，最后才写数据库记录。
 */
export async function storeCover(
  db: Db,
  owner: CoverOwner,
  input: Buffer,
  sourceUrl: string,
): Promise<Media> {
  const image = await processImage(input);
  const id = randomUUID();
  const keys = storageKeys(id, image);
  const storage = getStorage();
  await Promise.all([
    storage.put(keys.original, image.variants.original.data),
    storage.put(keys.medium, image.variants.medium.data),
    storage.put(keys.thumb, image.variants.thumb.data),
  ]);

  const ownerWhere =
    "workId" in owner ? eq(media.workId, owner.workId) : eq(media.editionId, owner.editionId);
  const { row, stale } = await db.transaction(async (tx) => {
    const stale = await tx.delete(media).where(ownerWhere).returning({
      id: media.id,
      originalKey: media.originalKey,
      mediumKey: media.mediumKey,
      thumbKey: media.thumbKey,
    });
    const [row] = await tx
      .insert(media)
      .values({
        id,
        workId: "workId" in owner ? owner.workId : null,
        editionId: "editionId" in owner ? owner.editionId : null,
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

// 被换下来的封面的文件。记录删掉之后才轮到它们。
async function removeFiles(
  storage: Storage,
  rows: { id: string; originalKey: string; mediumKey: string; thumbKey: string }[],
): Promise<void> {
  const keys = rows.flatMap((row) => [row.originalKey, row.mediumKey, row.thumbKey]);
  const results = await Promise.allSettled(keys.map((key) => storage.delete(key)));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`删除旧的封面文件失败：${keys[index]}`, result.reason);
    }
  });
}

// 封面没有就补一张。下载或处理失败不算导入失败，交给调用方记一条警告。
async function ensureCover(
  db: Db,
  owner: CoverOwner,
  coverUrl: string | null,
  options: ImportOptions,
): Promise<Pick<ImportOutcome, "coverMediaId" | "coverAdded">> {
  if (options.skipCover || !coverUrl) return { coverMediaId: null, coverAdded: false };
  const current = await findCoverId(db, owner);
  if (current) return { coverMediaId: current, coverAdded: false };
  const data = await downloadCover(coverUrl, options);
  if (!data) return { coverMediaId: null, coverAdded: false };
  const row = await storeCover(db, owner, data, coverUrl);
  return { coverMediaId: row.id, coverAdded: true };
}

// ---------- 写 ----------

/**
 * 把一条豆瓣条目写进公共目录。
 * 一个条目是一个版本，归到同一本书的作品下，没有这样的作品就新建一个。
 * 之前导过的条目不动，只补上缺的封面。
 */
export async function importBook(
  db: Db,
  book: DoubanBook,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const existing = await findEdition(db, "douban", book.subjectId);
  if (existing) {
    const cover = await ensureCover(
      db,
      { editionId: existing.editionId },
      book.coverUrl,
      options,
    );
    return {
      workId: existing.workId,
      editionId: existing.editionId,
      coverMediaId: cover.coverMediaId,
      coverAdded: cover.coverAdded,
      created: false,
    };
  }

  const { work, edition } = toBookAttributes(book);
  const { workId, editionId } = await db.transaction(async (tx) => {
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
          category: "book",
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
        raw: {
          title: book.title,
          rating: book.rating,
          votes: book.votes,
          publisher: book.publisher,
          publishYear: book.publishYear,
          coverUrl: book.coverUrl,
        },
      },
    ];
    if (book.isbn) {
      ids.push({ source: "isbn", externalId: book.isbn, editionId: release.id });
    }
    await tx.insert(externalIds).values(ids).onConflictDoNothing();

    return { workId, editionId: release.id };
  });

  const cover = await ensureCover(db, { editionId }, book.coverUrl, options);
  return {
    workId,
    editionId,
    coverMediaId: cover.coverMediaId,
    coverAdded: cover.coverAdded,
    created: true,
  };
}

/**
 * 把一个外部来源的作品写进公共目录。
 * 之前导过的只更新资料，封面有了就不动；旧资料里这次没读到的部分，由 input.mergeRaw 决定留不留。
 */
export async function importWork(
  db: Db,
  input: CatalogWorkInput,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const { workId, created } = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        workId: externalIds.workId,
        id: externalIds.id,
        raw: externalIds.raw,
      })
      .from(externalIds)
      .where(
        and(
          eq(externalIds.source, input.source),
          eq(externalIds.externalId, input.externalId),
        ),
      )
      .limit(1);
    if (existing?.workId) {
      await tx
        .update(works)
        .set({
          title: input.title,
          attributes: input.attributes,
          popularity: input.popularity,
        })
        .where(eq(works.id, existing.workId));
      await tx
        .update(externalIds)
        .set({
          raw: input.mergeRaw ? input.mergeRaw(existing.raw ?? {}) : input.raw,
          fetchedAt: new Date(),
        })
        .where(eq(externalIds.id, existing.id));
      return { workId: existing.workId, created: false };
    }

    const [work] = await tx
      .insert(works)
      .values({
        title: input.title,
        category: input.category,
        attributes: input.attributes,
        popularity: input.popularity,
      })
      .returning({ id: works.id });
    await tx
      .insert(externalIds)
      .values({
        source: input.source,
        externalId: input.externalId,
        workId: work.id,
        raw: input.raw,
      })
      .onConflictDoNothing();
    return { workId: work.id, created: true };
  });

  const cover = await ensureCover(db, { workId }, input.coverUrl, options);
  return {
    workId,
    editionId: null,
    coverMediaId: cover.coverMediaId,
    coverAdded: cover.coverAdded,
    created,
  };
}
