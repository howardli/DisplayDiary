// 一条豆瓣条目写进公共目录：一个条目是一个作品、一个版本，一起新建、一起刷新。书和唱片都走这里
// （见 books.ts 的 importBook、music.ts 的 importMusic），差别只在条目上读到什么。
// 目录里不归并：同一个东西的几个条目就是几个作品。各空间自己录的和目录里同一样东西的，也不在这里并，
// 由人在藏品的详情页上确认（见 src/lib/items/queries/merge.ts）。目录里的书和唱片每个作品就一个条目；
// 万一还有名下不止一个目录版本的，不跟着其中一条换，见 followsSubject。
// 只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { and, eq, sql } from "drizzle-orm";
import { editions, externalIds, works } from "../../../db/schema.ts";
import type { Database, Tx } from "../../../db/types.ts";
import type { Attributes } from "../../templates/validation.ts";
import type { BuiltInTemplateId } from "../../templates/built-in.ts";
import type { WorkNames } from "../../works/names.ts";
import { ensureCover } from "./covers.ts";
import { sameData } from "./lookup.ts";
import { retitleItems } from "./shared.ts";
import type { ImportOptions, ImportOutcome } from "./types.ts";

/** 目录里的一条条目现在存着的：它的作品、版本，和记着条目编号的那一行。 */
export interface StoredSubject {
  workId: string;
  workTitle: string;
  editionId: string;
  // 版本层现在存着的资料
  attributes: Attributes;
  // 记着条目编号和原始资料的那一行
  rowId: string;
  raw: Record<string, unknown>;
  // 作品、版本归哪个空间。目录里的才是 null
  workOwnerId: string | null;
  editionOwnerId: string | null;
  // 作品名下有几个目录里的版本
  catalogEditions: number;
}

/**
 * 作品名下有几个公共目录里的版本（子查询）。
 * 只能配合查询构造器用：作品那一列带着表名，不会和子查询里的 editions 混淆。
 * store/subjects.ts 和 scripts/catalog-rebuild.mts 共用。
 */
export const catalogEditionsCount = () =>
  sql<number>`(select count(*)::int from ${editions} where ${editions.workId} = ${works.id} and ${editions.ownerSpaceId} is null)`;

/** 目录里的这个条目，没导过时是 null。source 是条目编号的来源：douban（书）、douban-music（唱片）。 */
export async function findSubject(
  db: Database,
  source: string,
  subjectId: string,
): Promise<StoredSubject | null> {
  const [row] = await db
    .select({
      workId: works.id,
      workTitle: works.title,
      workOwnerId: works.ownerSpaceId,
      editionId: editions.id,
      editionOwnerId: editions.ownerSpaceId,
      attributes: editions.attributes,
      rowId: externalIds.id,
      raw: externalIds.raw,
      catalogEditions: catalogEditionsCount(),
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .innerJoin(works, eq(editions.workId, works.id))
    .where(and(eq(externalIds.source, source), eq(externalIds.externalId, subjectId)))
    .limit(1);
  return row ?? null;
}

/**
 * 作品跟着条目走：它是目录里的，名下就这一个目录版本。刷新时标题、基本信息、热度换成条目上现在的。
 * 迁移 0023 以后目录里的书和唱片都是这样。万一还有名下不止一个目录版本的（一个作品下好几个条目，手工并进去的），
 * 不能跟着其中一个换：那种作品不动。
 */
export const followsSubject = (stored: StoredSubject): boolean =>
  stored.workOwnerId === null && stored.catalogEditions === 1;

/** 要写进公共目录的一条条目。 */
export interface SubjectInput {
  // 条目编号的来源：douban（书）、douban-music（唱片）
  source: string;
  subjectId: string;
  templateId: BuiltInTemplateId;
  // 作品：标题和基本信息，都是条目上写的
  title: string;
  work: Attributes;
  // 作品别的叫法。不给就不动作品上原来的名字
  names?: WorkNames;
  popularity: number | null;
  edition: Attributes;
  raw: Record<string, unknown>;
  coverUrl: string | null;
  // 除了条目编号，还要记在这个版本上的外部编号，比如书的 ISBN
  editionIds?: readonly { source: string; externalId: string }[];
}

/** 写进去的那一对：作品的编号、版本的编号，和这次做没做什么。 */
interface Written {
  workId: string;
  editionId: string;
  created: boolean;
  changed: boolean;
}

/** 没导过的：作品、版本一起新建，记上条目编号和另外的外部编号。并发冲突时回收刚建的行并复用已存在的条目。 */
async function createSubject(tx: Tx, subject: SubjectInput): Promise<Written> {
  const [work] = await tx
    .insert(works)
    .values({
      title: subject.title,
      templateId: subject.templateId,
      attributes: subject.work,
      popularity: subject.popularity,
      ...(subject.names ? { chineseName: subject.names.chineseName, aliases: [...subject.names.aliases] } : {}),
    })
    .returning({ id: works.id });
  const [edition] = await tx
    .insert(editions)
    .values({ workId: work.id, attributes: subject.edition })
    .returning({ id: editions.id });

  // 主条目编号先插并核对是否落库：若并发导入抢先写入了同一条目，立刻删掉刚建的孤儿作品（级联版本）并复用赢家
  const [claimed] = await tx
    .insert(externalIds)
    .values({
      source: subject.source,
      externalId: subject.subjectId,
      editionId: edition.id,
      raw: subject.raw,
    })
    .onConflictDoNothing()
    .returning({ id: externalIds.id });
  if (!claimed) {
    await tx.delete(works).where(eq(works.id, work.id));
    const [winner] = await tx
      .select({ workId: editions.workId, editionId: editions.id })
      .from(externalIds)
      .innerJoin(editions, eq(externalIds.editionId, editions.id))
      .where(and(eq(externalIds.source, subject.source), eq(externalIds.externalId, subject.subjectId)))
      .limit(1);
    if (winner) {
      return { workId: winner.workId, editionId: winner.editionId, created: false, changed: false };
    }
    throw new Error(`并发收录豆瓣条目 ${subject.source}:${subject.subjectId} 冲突且未找到已有记录`);
  }

  // 另外的外部编号先到先得：同一个 ISBN 偶尔会出现在两个条目上，比如套装和单册
  if (subject.editionIds && subject.editionIds.length > 0) {
    await tx
      .insert(externalIds)
      .values(subject.editionIds.map((id) => ({ ...id, editionId: edition.id })))
      .onConflictDoNothing();
  }
  return { workId: work.id, editionId: edition.id, created: true, changed: true };
}

/**
 * 作品跟着条目走时（见 followsSubject），标题、基本信息、热度换成条目上现在的。
 * 别的叫法是条目上来的，人工核对过的（见 catalog:aliases）就是作品自己的资料，不再跟着换。
 * 标题变了，名下藏品的展示标题跟着换。交回有没有改。
 */
async function refreshWork(tx: Tx, workId: string, subject: SubjectInput): Promise<boolean> {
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
  const renamed =
    subject.names !== undefined &&
    work.checkedAt === null &&
    (work.chineseName !== subject.names.chineseName || !sameData(work.aliases, subject.names.aliases));
  const refacted =
    work.title !== subject.title ||
    !sameData(work.attributes, subject.work) ||
    work.popularity !== subject.popularity;
  if (!renamed && !refacted) return false;
  await tx
    .update(works)
    .set({
      ...(refacted
        ? { title: subject.title, attributes: subject.work, popularity: subject.popularity }
        : {}),
      ...(renamed && subject.names ? { chineseName: subject.names.chineseName, aliases: [...subject.names.aliases] } : {}),
    })
    .where(eq(works.id, workId));
  if (refacted && work.title !== subject.title) await retitleItems(tx, workId, subject.title);
  return true;
}

/** 导过的：版本上的资料和原始资料换成现在的，作品跟着条目走的话也换。 */
async function refreshSubject(
  tx: Tx,
  stored: StoredSubject,
  subject: SubjectInput,
): Promise<Written> {
  let changed = false;
  // 别人自己在这个作品下录的版本不归来源管，不碰
  if (stored.editionOwnerId === null && !sameData(stored.attributes, subject.edition)) {
    await tx
      .update(editions)
      .set({ attributes: subject.edition })
      .where(eq(editions.id, stored.editionId));
    changed = true;
  }
  if (!sameData(stored.raw, subject.raw)) {
    await tx
      .update(externalIds)
      .set({ raw: subject.raw, fetchedAt: new Date() })
      .where(eq(externalIds.id, stored.rowId));
    changed = true;
  }
  if (subject.editionIds && subject.editionIds.length > 0) {
    await tx
      .insert(externalIds)
      .values(subject.editionIds.map((id) => ({ ...id, editionId: stored.editionId })))
      .onConflictDoNothing();
  }
  if (followsSubject(stored)) changed = (await refreshWork(tx, stored.workId, subject)) || changed;
  return {
    workId: stored.workId,
    editionId: stored.editionId,
    created: false,
    changed,
  };
}

/**
 * 把一条条目写进公共目录：没导过的，作品和版本一起新建；导过的刷新，还是这一对。
 * 刷新时版本上的资料和原始资料换成现在的，一模一样就不动。
 * 名下不止一个目录版本的作品（见 followsSubject）不跟着条目换，只刷新它的这一个版本。
 * 封面按 ensureCover 的规矩补上缺的。交回写进去的结果。
 */
export async function writeSubject(
  db: Database,
  stored: StoredSubject | null,
  subject: SubjectInput,
  options: ImportOptions = {},
): Promise<ImportOutcome> {
  const written = await db.transaction(async (tx) =>
    stored ? refreshSubject(tx, stored, subject) : createSubject(tx, subject),
  );
  const cover = await ensureCover(db, written.editionId, subject.coverUrl, options);
  return {
    workId: written.workId,
    editionId: written.editionId,
    coverMediaId: cover.coverMediaId,
    coverAdded: cover.coverAdded,
    created: written.created,
    changed: written.changed,
  };
}
