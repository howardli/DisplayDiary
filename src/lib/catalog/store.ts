// 把外部资料写进公共目录：作品、版本、外部编号和封面。
// 数据库连接由调用方传入，脚本和以后的服务器接口都能用。只能在服务器端或脚本里使用。

import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, or, sql, type ExtractTablesWithRelations } from "drizzle-orm";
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
import { normalizeKey, toBookAttributes, type DoubanBook } from "./douban.ts";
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
  // 导进来的版本。有作品就有版本：作品没带版本的信息时，它是那个默认版本
  editionId: string;
  coverMediaId: string | null;
  // false 表示之前导过，这次只是补了缺的封面，或者什么都没动
  created: boolean;
  // true 表示这张封面是这次才下载的
  coverAdded: boolean;
  // 这张封面是换掉原来那张的。只有 importEdition 会换封面，别的导入没给就是没有
  replacedCover?: boolean;
  // 这一条这次有没有东西变了（新建、资料变了、封面换了）。
  // 只有 importEdition 做“没变就不动”，别的导入每次都写，没给就当是变了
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
  // 这一次导入里已经下过的图（地址 → 下到的内容）。同一个地址第二次要时不再下载：
  // 作品的封面和排头那个版本的封面常常是同一张图
  downloads?: Map<string, Promise<Buffer | null>>;
}

/** 准备写进公共目录的一个作品。 */
export interface CatalogWorkInput {
  // 作品按哪个自带的模板记
  templateId: BuiltInTemplateId;
  title: string;
  attributes: Attributes;
  popularity: number | null;
  source: string;
  externalId: string;
  coverUrl: string | null;
  // 表单字段放不下的资料，比如豆瓣的名次和评分
  raw: Record<string, unknown>;
  // 之前导过时，用它把旧资料里这次没读到的部分留下来。不给就直接用新的覆盖
  mergeRaw?: (previous: Record<string, unknown>) => Record<string, unknown>;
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

/** 一个作品或版本现在的封面连同它的来源地址，没有时是 null。 */
export async function findCover(
  db: Db,
  owner: CoverOwner,
): Promise<{ id: string; sourceUrl: string | null } | null> {
  const ownerWhere =
    "workId" in owner ? eq(media.workId, owner.workId) : eq(media.editionId, owner.editionId);
  const [row] = await db
    .select({ id: media.id, sourceUrl: media.sourceUrl })
    .from(media)
    .where(ownerWhere)
    .limit(1);
  return row ?? null;
}

/** 一个作品或版本现在的封面，没有时是 null。 */
export async function findCoverId(db: Db, owner: CoverOwner): Promise<string | null> {
  return (await findCover(db, owner))?.id ?? null;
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
    .where(and(isNull(works.ownerSpaceId), eq(works.templateId, "book"), eq(works.title, title)));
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
  owner: CoverOwner,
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

/** 下载一张封面。这一次导入里下过同一个地址的话，直接用下到的那份。 */
function loadCover(url: string, options: ImportOptions): Promise<Buffer | null> {
  const pending = options.downloads?.get(url);
  if (pending) return pending;
  const fetched = downloadCover(url, options);
  options.downloads?.set(url, fetched);
  return fetched;
}

/**
 * 封面没有就补一张。下载或处理失败不算导入失败，交给调用方记一条警告。
 * replaceChanged：来源上的图换了（地址和当初下载的那张不一样）就重新下载，换掉原来的。
 * 豆瓣的封面地址会变来变去，它的图片服务器又限流量，所以书的导入不开这个。
 * 录入时现场收录（按 ISBN、贴链接）也用它：资料先写进去，封面另外下。
 */
export async function ensureCover(
  db: Db,
  owner: CoverOwner,
  coverUrl: string | null,
  options: ImportOptions,
  replaceChanged = false,
): Promise<Pick<ImportOutcome, "coverMediaId" | "coverAdded" | "replacedCover">> {
  const kept = (coverMediaId: string | null) => ({ coverMediaId, coverAdded: false });
  if (options.skipCover || !coverUrl) return kept(null);
  const current = await findCover(db, owner);
  // 已经有封面，而且不用管它换没换：不动
  if (current && !(replaceChanged && current.sourceUrl !== coverUrl)) return kept(current.id);
  const data = await loadCover(coverUrl, options);
  // 新的没下到：原来有的话留着原来的
  if (!data) return kept(current?.id ?? null);
  const row = await storeCover(db, owner, data, coverUrl);
  return { coverMediaId: row.id, coverAdded: true, replacedCover: current !== null };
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

/** 一个作品最早的那个版本，也就是它的默认版本。它下面一个版本都没有时是 null。 */
export async function defaultEditionId(db: Db, workId: string): Promise<string | null> {
  const [first] = await db
    .select({ id: editions.id })
    .from(editions)
    .where(eq(editions.workId, workId))
    .orderBy(asc(editions.createdAt))
    .limit(1);
  return first?.id ?? null;
}

/**
 * 这个作品的默认版本：有作品就有版本。它下面已经有版本了，就交回最早的那一个，没有就建一个。
 * 默认版本什么都不填：是实体还是数字，留给录入的人自己选。
 * 归属跟着作品走：公共目录里的作品，它的默认版本也在公共目录里。
 */
async function ensureDefaultEdition(tx: Tx, workId: string): Promise<string> {
  const found = await defaultEditionId(tx, workId);
  if (found) return found;
  const [created] = await tx
    .insert(editions)
    .values({ workId, attributes: {} })
    .returning({ id: editions.id });
  return created.id;
}

/**
 * 把一个外部来源的作品写进公共目录，它下面带一个默认版本。
 * 之前导过的只更新资料，封面有了就不动；旧资料里这次没读到的部分，由 input.mergeRaw 决定留不留。
 */
export async function importWork(
  db: Db,
  input: CatalogWorkInput,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const { workId, editionId, created } = await db.transaction(async (tx) => {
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
      // 很早以前导进来的作品可能还没有版本，补上默认的
      const editionId = await ensureDefaultEdition(tx, existing.workId);
      return { workId: existing.workId, editionId, created: false };
    }

    const [work] = await tx
      .insert(works)
      .values({
        title: input.title,
        templateId: input.templateId,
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
    // 有作品就有版本：没带版本信息的作品，下面建一个默认版本
    const editionId = await ensureDefaultEdition(tx, work.id);
    return { workId: work.id, editionId, created: true };
  });

  const cover = await ensureCover(db, { workId }, input.coverUrl, options);
  return {
    workId,
    editionId,
    coverMediaId: cover.coverMediaId,
    coverAdded: cover.coverAdded,
    created,
  };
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
  // 作品的封面。来源上换了图（地址变了）才换掉
  workCoverUrl: string | null;
}

/**
 * 把一个外部来源的版本写进公共目录，归到它的作品下。
 * 作品按 workExternalId 认，版本按 externalId 认。之前导过的，资料和库里的一模一样就不动，变了才写回去；
 * 封面也是：来源上还是原来那张就不动，换了图才重新下载（新的没下到就留着原来的）。
 * 一个游戏在各个平台、各个地区的版本就是这么导进来的，见 src/lib/catalog/launchbox.ts。
 * 作品的别名（中文名、简称）不归来源管：来源的数据里没有它，这里新建时不写、更新时不碰（见 catalog:aliases --apply）。
 * 入了库就不删：只写、只改。
 */
export async function importEdition(
  db: Db,
  input: CatalogEditionInput,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const { workId, editionId, created, changed, moved } = await db.transaction(async (tx) => {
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
      // 来源把这个条目归到了另一个作品下（多半是改了名字）：挪过去。藏品指着的是版本，跟着走
      const moved = existing.workId !== workId;
      if (moved) {
        await tx
          .update(editions)
          .set({ workId })
          .where(eq(editions.id, existing.editionId));
        await carryOverAliases(tx, existing.workId, workId);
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
    return { workId, editionId: edition.id, created: true, changed: true, moved: false };
  });

  // 作品的封面和排头那个版本的封面是同一张图：只下载一次。
  // 没弄成也不算这一条出错（见 ensureCoverSoftly）：资料已经写进去了，封面留着以后补
  const covers: ImportOptions = { ...options, downloads: new Map() };
  const cover = await ensureCoverSoftly(db, { editionId }, input.coverUrl, covers, true);
  const workCover = input.workCoverUrl
    ? await ensureCoverSoftly(db, { workId }, input.workCoverUrl, covers, true)
    : null;
  return {
    workId,
    editionId,
    coverMediaId: cover.coverMediaId,
    coverAdded: cover.coverAdded,
    replacedCover: cover.replacedCover,
    // 版本的封面没弄成就说它的；版本本来就没有图时，说作品的
    coverFailed: cover.coverFailed ?? workCover?.coverFailed ?? null,
    created,
    changed: created || changed || cover.coverAdded || Boolean(workCover?.coverAdded),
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
  owner: CoverOwner,
  coverUrl: string | null,
  options: ImportOptions,
  replaceChanged: boolean,
): Promise<Pick<ImportOutcome, "coverMediaId" | "coverAdded" | "replacedCover" | "coverFailed">> {
  try {
    const cover = await ensureCover(db, owner, coverUrl, options, replaceChanged);
    return { ...cover, coverFailed: null };
  } catch (error) {
    if (error instanceof CoverRefusedError) throw error;
    return {
      coverMediaId: await findCoverId(db, owner),
      coverAdded: false,
      replacedCover: false,
      coverFailed: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 版本挪到了另一个作品下之后，把旧作品的中文名、别名连同核对的那一笔也挪过去（见 importEdition）。
 * 只在新作品还没核对过时挪：它自己核对过了，中文名就是它自己的，不覆盖。旧作品有中文名就带过去，没有的话新作品自己的留着。
 * 旧作品腾空了要删掉（见 removeEmptyWorks），不挪的话这些就跟着丢了：它们不在来源的数据里，同步补不回来。
 */
async function carryOverAliases(tx: Tx, fromWorkId: string, toWorkId: string): Promise<void> {
  const columns = { aliases: works.aliases, checkedAt: works.aliasesCheckedAt };
  const [from] = await tx.select(columns).from(works).where(eq(works.id, fromWorkId)).limit(1);
  const [to] = await tx.select(columns).from(works).where(eq(works.id, toWorkId)).limit(1);
  if (!from || !to || to.checkedAt !== null) return;
  if (from.aliases.length === 0 && from.checkedAt === null) return;
  await tx
    .update(works)
    .set({
      aliases: from.aliases.length > 0 ? from.aliases : to.aliases,
      aliasesCheckedAt: from.checkedAt ?? new Date(),
    })
    .where(eq(works.id, toWorkId));
}

/**
 * 给没有封面的作品补上封面：取它名下评分数最多的那个有封面的版本的图，和导入时一个规矩（见 launchbox.ts 的 toEditions）。
 * 排头那个版本的封面没下到时用得上：作品的封面跟着它走，它没有图，就从别的版本里取一张。
 * 交回补上了几个。图这次没弄到的留着，下次再补：一个作品补不上不碍着别的，被图片服务器拒绝了才停。
 */
export async function repairWorkCovers(db: Db, source: string): Promise<number> {
  const bare = await db
    .select({ id: works.id })
    .from(works)
    .innerJoin(externalIds, and(eq(externalIds.workId, works.id), eq(externalIds.source, source)))
    .where(sql`not exists (select 1 from ${media} where ${media.workId} = ${works.id} and ${media.spaceId} is null)`);
  let repaired = 0;
  for (const { id } of bare) {
    const candidates = await db
      .select({
        entryId: externalIds.externalId,
        ratingCount: sql<number>`coalesce((${externalIds.raw}->>'ratingCount')::float8, 0)`,
        sourceUrl: media.sourceUrl,
      })
      .from(editions)
      .innerJoin(externalIds, and(eq(externalIds.editionId, editions.id), eq(externalIds.source, source)))
      .innerJoin(media, and(eq(media.editionId, editions.id), isNull(media.spaceId)))
      .where(eq(editions.workId, id));
    // 评分数多的在前，一样多时编号小的在前
    candidates.sort(
      (a, b) => b.ratingCount - a.ratingCount || Number(a.entryId.split(":")[0]) - Number(b.entryId.split(":")[0]),
    );
    const top = candidates[0];
    if (!top?.sourceUrl) continue;
    try {
      const cover = await ensureCover(db, { workId: id }, top.sourceUrl, {}, true);
      if (cover.coverAdded) repaired++;
    } catch (error) {
      if (!(error instanceof CoverRefusedError)) continue;
      // 图片服务器开始拒绝了：剩下的下次再补，别一张接一张地再去要
      console.warn(`给作品补封面时被图片服务器拒绝了，剩下的下次再补：${error.message}`);
      break;
    }
  }
  return repaired;
}

/**
 * 把这个来源里一个版本都不剩的作品从公共目录删掉（封面和外部编号跟着级联删掉），交回删了几个。
 * 有作品就有版本，这样的作品是版本挪走了剩下的：来源把条目改了名字，一组条目并到了另一个作品下
 * （见 launchbox-sync.ts 的 resolveWorks）。这是导入和同步唯一会删作品的地方：
 * 游戏本身没丢，在新的名字下，旧作品的中文名和核对的那一笔挪版本时已经带过去了（见 carryOverAliases）。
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
 * 以及它们现在的封面是从哪个地址下来的（按库里的编号，没有封面的不在里面）。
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
  // 公共目录里的封面：不归任何空间，挂在作品或版本上
  const coverRows = await db
    .select({ ownerId: sql<string | null>`coalesce(${media.workId}, ${media.editionId})`, sourceUrl: media.sourceUrl })
    .from(media)
    .where(and(isNull(media.spaceId), or(isNotNull(media.workId), isNotNull(media.editionId))));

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
    if (row.ownerId) state.coverUrls.set(row.ownerId, row.sourceUrl);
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
