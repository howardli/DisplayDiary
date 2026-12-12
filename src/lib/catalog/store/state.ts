// 公共目录现在的状态：某个来源导进来的东西现在存着什么（importedState，换了一份数据之后在内存里比对用）、
// 只刷作品的热度（refreshPopularity）、把一个版本都不剩的作品删掉（removeEmptyWorks）。
// 数据库连接由调用方传入，脚本和服务器接口都能用。只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { editions, externalIds, media, workRelations, works } from "../../../db/schema.ts";
import type { Database } from "../../../db/types.ts";
import { inCatalog } from "./lookup.ts";
import { forEachBatch } from "./shared.ts";

/**
 * 把这个来源里一个版本都不剩的作品从公共目录删掉（外部编号跟着级联删掉），交回删了几个。
 * 有作品就有版本，这样的作品是版本挪走了剩下的：来源把条目改了名字，一组条目并到了另一个作品下
 * （见 launchbox/sync.ts 的 resolveWorks）。这是导入和同步唯一会删作品的地方：
 * 游戏本身没丢，在新的名字下，旧作品的中文名、别名和核对的那一笔挪版本时已经带过去了（见 carryOverNames）。
 * 自己在这个作品下录的版本也算数，还有就不删。
 */
export async function removeEmptyWorks(db: Database, source: string): Promise<number> {
  const empty = await db
    .select({ id: works.id })
    .from(works)
    .innerJoin(externalIds, and(eq(externalIds.workId, works.id), eq(externalIds.source, source)))
    .where(
      and(
        sql`not exists (select 1 from ${editions} where ${editions.workId} = ${works.id})`,
        // 兜底：如果还有未迁走的作品关联指着它，不删，防止 onDelete: cascade 误删用户关联
        sql`not exists (select 1 from ${workRelations} where ${workRelations.fromWorkId} = ${works.id} or ${workRelations.toWorkId} = ${works.id})`,
      ),
    );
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
interface ImportedEdition {
  id: string;
  attributes: Record<string, unknown>;
  raw: Record<string, unknown>;
  // 它现在挂在哪个作品下：那个作品的外部编号。作品没有这个来源的编号时是 null
  workExternalId: string | null;
}

/**
 * 从某个来源导进来的东西，换了一份数据之后在内存里比对用（见 src/lib/catalog/launchbox/sync.ts）：
 * 每个版本的外部编号和它现在挂在哪个作品下、每个作品和版本现在存着的资料，
 * 以及每个版本现在的封面是从哪个地址下来的（按库里的编号，没有封面的不在里面）。
 */
export interface ImportedState {
  editionIds: string[];
  works: Map<string, ImportedWork>;
  editions: Map<string, ImportedEdition>;
  coverUrls: Map<string, string | null>;
}

export async function importedState(db: Database, source: string): Promise<ImportedState> {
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

/** 公共目录里某个豆瓣来源（书、唱片）的已有条目：版本、原始资料、封面来源和热度。导入与刷新脚本共用。 */
export interface ImportedSubject {
  editionId: string;
  subjectId: string;
  raw: Record<string, unknown>;
  coverSource: string | null;
  popularity: number | null;
}

/** 查出公共目录里指定来源（如 douban、douban-music）的全部条目。 */
export async function importedSubjects(
  db: Database,
  source: string,
): Promise<ImportedSubject[]> {
  return db
    .select({
      editionId: editions.id,
      subjectId: externalIds.externalId,
      raw: externalIds.raw,
      coverSource: media.sourceUrl,
      popularity: works.popularity,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .innerJoin(works, eq(editions.workId, works.id))
    .leftJoin(media, and(eq(media.editionId, editions.id), isNull(media.spaceId)))
    .where(inCatalog(source));
}

/**
 * 只刷作品的热度（联想排序用的那个数）。同步时只有评分变了的作品走这里，不算“变了”，别的一个字不动。
 * ratings：作品的外部编号 → 新的热度。
 */
export async function refreshPopularity(
  db: Database,
  source: string,
  ratings: ReadonlyMap<string, number | null>,
): Promise<void> {
  await forEachBatch([...ratings], async (slice) => {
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
    if (changes.length === 0) return;
    // 一条语句刷完；不经过 drizzle 的 set，更新时间不动
    await db.execute(
      sql`update works set popularity = v.popularity
          from jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) as v(id uuid, popularity int)
          where works.id = v.id`,
    );
  });
}
