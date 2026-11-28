// 藏品的查询和删除。只能在服务器端使用。
import "server-only";
import { and, asc, count, desc, eq, ilike, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  areas,
  editions,
  items,
  media,
  type Area,
  type Edition,
  type Item,
  type Media,
  type Work,
  works,
  workRelations,
} from "@/db/schema";
import {
  attrLabel,
  attrLabels,
  findField,
  getCategory,
  isFormat,
  type Format,
} from "@/lib/categories/registry";
import { deleteMediaFiles, listPhotos } from "@/lib/media/queries";
import {
  PAGE_SIZE,
  type ItemCard,
  type ItemFilters,
  type ItemPage,
  type SortKey,
} from "./types";

const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

// 归这个空间的作品，或者公共目录里的作品。公共目录不归任何空间，所有空间都能引用。
const visibleToSpace = (spaceId: string) =>
  sql`(${works.ownerSpaceId} = ${spaceId} or ${works.ownerSpaceId} is null)`;
const editionVisibleToSpace = (spaceId: string) =>
  sql`(${editions.ownerSpaceId} = ${spaceId} or ${editions.ownerSpaceId} is null)`;

// 带表名的列。查询构造器只查一张表时不给列名加表名，连写在查询列表里的子查询也不加，
// 所以子查询里“另一张表的列”要在这里把表名写死，否则条件会变成 media 自己的两列相比较，永远查不到封面。
const qualified = (table: PgTable, column: string) =>
  sql`${table}.${sql.identifier(column)}`;

// 一张封面的编号：挂在某个版本上的，或者挂在某个作品上的。
const coverId = (ownerColumn: "edition_id" | "work_id", ownerId: SQL) =>
  sql<string | null>`(
    select ${qualified(media, "id")} from ${media}
    where ${qualified(media, ownerColumn)} = ${ownerId}
    limit 1
  )`;

// 版本的官方封面
const editionCoverMediaId = coverId("edition_id", qualified(editions, "id")).as(
  "edition_cover_media_id",
);

// 作品的官方封面，比如公共目录里的游戏封面、电影海报、专辑封面。
// 它用在连了版本表的查询里，作品编号从版本上取。
const workCoverMediaId = coverId("work_id", qualified(editions, "work_id")).as(
  "work_cover_media_id",
);

// 类别字段都存在 jsonb 里，统一用“包含”来判断：
// 数组字段看是否包含这一项，单值字段看是否相等。
const contains = (column: AnyPgColumn, value: object) =>
  sql`${column} @> ${JSON.stringify(value)}::jsonb`;

// 卡片需要的数据。展示区的页面也要用，所以导出。
export const cardColumns = {
  id: items.id,
  title: items.title,
  category: items.category,
  createdAt: items.createdAt,
  acquiredAt: items.acquiredAt,
  editionAttributes: editions.attributes,
  coverMediaId: sql<string | null>`(
    select ${media.id} from ${media}
    where ${media.itemId} = ${items.id}
    order by ${media.isCover} desc, ${media.sortOrder} asc
    limit 1
  )`.as("cover_media_id"),
  editionCoverMediaId,
  workCoverMediaId,
  photoCount: sql<number>`(
    select count(*)::int from ${media} where ${media.itemId} = ${items.id}
  )`.as("photo_count"),
};

export type CardRow = {
  id: string;
  title: string;
  category: string;
  createdAt: Date;
  acquiredAt: string | null;
  editionAttributes: Record<string, unknown> | null;
  coverMediaId: string | null;
  editionCoverMediaId: string | null;
  workCoverMediaId: string | null;
  photoCount: number;
};

export function toCard(row: CardRow): ItemCard {
  const category = getCategory(row.category);
  const attributes = row.editionAttributes;
  const format: Format | null = isFormat(attributes?.format)
    ? attributes.format
    : null;
  return {
    id: row.id,
    title: row.title,
    category: row.category as ItemCard["category"],
    createdAt: row.createdAt.toISOString(),
    acquiredAt: row.acquiredAt,
    // 没有照片的藏品用版本的官方封面，版本没有再用作品的
    coverMediaId: row.coverMediaId ?? row.editionCoverMediaId ?? row.workCoverMediaId,
    photoCount: row.photoCount,
    format,
    badges: category
      ? category.badges.flatMap((key) => attrLabels(category, "edition", attributes, key))
      : [],
    subtitle: category
      ? category.subtitle
          .map((key) => attrLabel(category, "edition", attributes, key))
          .filter(Boolean)
          .join(" · ")
      : "",
  };
}

/** 按排序方式排出先后。搜索结果和还没归类的藏品用这个，展示区里的顺序是手动排的。 */
export function sortItems(sort: SortKey): SQL[] {
  if (sort === "title") return [asc(items.title)];
  if (sort === "acquired") {
    return [sql`${items.acquiredAt} desc nulls last`, desc(items.createdAt)];
  }
  return [desc(items.createdAt)];
}

/** 一页藏品，按筛选条件和排序给出卡片需要的数据。 */
export async function listItems(
  spaceId: string,
  filters: ItemFilters,
): Promise<ItemPage> {
  const category = getCategory(filters.category);

  const where: SQL[] = [eq(items.spaceId, spaceId)];
  // 版本层的筛选要连上版本表，所以单独收在一起。
  const editionWhere: SQL[] = [];

  if (category) where.push(eq(items.category, category.id));
  if (filters.q) {
    where.push(ilike(items.title, `%${escapeLike(filters.q)}%`));
  }
  if (filters.format) {
    editionWhere.push(contains(editions.attributes, { format: filters.format }));
  }
  for (const { layer, key, value } of filters.attributes) {
    // 只认这个类别里可以筛选的字段
    const field = category && findField(category, layer, key, filters.format);
    if (!field) continue;
    const expected = { [key]: field.kind === "multiselect" ? [value] : value };
    const condition =
      layer === "edition"
        ? contains(editions.attributes, expected)
        : contains(items.attributes, expected);
    (layer === "edition" ? editionWhere : where).push(condition);
  }
  // 没有版本的藏品不可能满足版本层的筛选
  if (editionWhere.length > 0) {
    where.push(sql`${items.editionId} = ${editions.id}`, ...editionWhere);
  }

  const [rows, totals] = await Promise.all([
    db
      .select(cardColumns)
      .from(items)
      .leftJoin(editions, eq(items.editionId, editions.id))
      .where(and(...where))
      .orderBy(...sortItems(filters.sort))
      .limit(PAGE_SIZE)
      .offset((filters.page - 1) * PAGE_SIZE),
    db
      .select({ total: count() })
      .from(items)
      .leftJoin(editions, eq(items.editionId, editions.id))
      .where(and(...where)),
  ]);

  const total = totals[0]?.total ?? 0;
  return {
    items: rows.map(toCard),
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export interface EditionLookup {
  editionId: string;
  workId: string;
  workTitle: string;
  editionAttributes: Record<string, unknown>;
  workAttributes: Record<string, unknown>;
  // 已经有几个藏品用了这个版本
  itemCount: number;
  // 版本的封面，版本没有时是作品的封面
  coverMediaId: string | null;
  // 来自公共目录，不归这个空间：只能引用，不能改，也不能换封面
  shared: boolean;
}

/**
 * 按标题找已经录过的版本，录入时用来直接选用。
 * 没给标题时列出这个类别最近录过的。
 */
export async function lookupEditions(
  spaceId: string,
  categoryId: string,
  query: string,
  limit = 8,
): Promise<EditionLookup[]> {
  const title = query.trim().slice(0, 100);
  const where = [
    visibleToSpace(spaceId),
    editionVisibleToSpace(spaceId),
    eq(works.category, categoryId),
  ];
  // 有搜索词时优先显示用得多的，其次是热门的；没有时按录入时间倒序
  const orderBy: SQL[] = title
    ? [sql`${itemCount} desc`, sql`${works.popularity} desc nulls last`, asc(works.title)]
    : [desc(editions.createdAt)];
  if (title) where.push(ilike(works.title, `%${escapeLike(title)}%`));

  const rows = await db
    .select({
      editionId: editions.id,
      editionAttributes: editions.attributes,
      workId: works.id,
      workTitle: works.title,
      workAttributes: works.attributes,
      itemCount,
      editionCoverMediaId,
      workCoverMediaId,
      ownerSpaceId: editions.ownerSpaceId,
    })
    .from(editions)
    .innerJoin(works, eq(editions.workId, works.id))
    .where(and(...where))
    .orderBy(...orderBy)
    .limit(limit);

  return rows.map((row) => ({
    editionId: row.editionId,
    editionAttributes: row.editionAttributes ?? {},
    workId: row.workId,
    workTitle: row.workTitle,
    workAttributes: row.workAttributes ?? {},
    itemCount: row.itemCount,
    coverMediaId: row.editionCoverMediaId ?? row.workCoverMediaId,
    shared: row.ownerSpaceId !== spaceId,
  }));
}

// 有几个藏品在用这个版本。
const itemCount = sql<number>`(
  select count(*)::int from ${items} where ${items.editionId} = ${editions.id}
)`.as("item_count");

export interface WorkLookup {
  workId: string;
  title: string;
  category: string;
  // 作品的封面
  coverMediaId: string | null;
}

/** 按标题找作品，用来选关联作品，或者在已有作品下新增版本。热门的排在前面。 */
export async function lookupWorks(
  spaceId: string,
  query: string,
  { category, excludeId, limit = 8 }: {
    category?: string;
    excludeId?: string;
    limit?: number;
  } = {},
): Promise<WorkLookup[]> {
  const title = query.trim().slice(0, 100);
  const where: SQL[] = [visibleToSpace(spaceId)];
  if (title) where.push(ilike(works.title, `%${escapeLike(title)}%`));
  if (category) where.push(eq(works.category, category));
  if (excludeId) where.push(sql`${works.id} <> ${excludeId}`);

  return db
    .select({
      workId: works.id,
      title: works.title,
      category: works.category,
      // 这条查询只查作品一张表，所以封面的子查询要把两边的表名都写死
      coverMediaId: coverId("work_id", qualified(works, "id")).as("cover_media_id"),
    })
    .from(works)
    .where(and(...where))
    .orderBy(sql`${works.popularity} desc nulls last`, asc(works.title))
    .limit(limit);
}

export interface WorkRelationView {
  type: string;
  workId: string;
  title: string;
}

export interface ItemDetail {
  item: Item;
  edition: Edition | null;
  work: Work | null;
  photos: Media[];
  editionCover: Media | null;
  // 作品的官方封面，比如公共目录里的游戏封面。版本没有封面时用它
  workCover: Media | null;
  // 放在哪个展示区里，没归类时是 null
  area: Pick<Area, "id" | "name"> | null;
  // 这个作品指向别的作品的关系
  outgoing: WorkRelationView[];
  // 别的作品指向这个作品的关系
  incoming: WorkRelationView[];
  // 有几个藏品共用这个版本
  editionUseCount: number;
}

/** 详情页和编辑页要的全部数据。找不到或者不属于这个空间时返回 null。 */
export async function getItemDetail(
  spaceId: string,
  itemId: string,
): Promise<ItemDetail | null> {
  const [item] = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
    .limit(1);
  if (!item) return null;

  const [edition] = item.editionId
    ? await db.select().from(editions).where(eq(editions.id, item.editionId)).limit(1)
    : [];
  const [work] = edition
    ? await db.select().from(works).where(eq(works.id, edition.workId)).limit(1)
    : [];

  // direction 说明找的是“它指向的”还是“指向它的”
  const relations = async (direction: "outgoing" | "incoming") => {
    if (!work) return [];
    const own = direction === "outgoing" ? workRelations.fromWorkId : workRelations.toWorkId;
    const other =
      direction === "outgoing" ? workRelations.toWorkId : workRelations.fromWorkId;
    return db
      .select({ type: workRelations.type, workId: works.id, title: works.title })
      .from(workRelations)
      .innerJoin(works, eq(other, works.id))
      .where(eq(own, work.id));
  };

  const [photos, editionCovers, workCovers, areaRows, outgoing, incoming, useCount] =
    await Promise.all([
      listPhotos(item.id),
      edition
        ? db.select().from(media).where(eq(media.editionId, edition.id)).limit(1)
        : [],
      work
        ? db.select().from(media).where(eq(media.workId, work.id)).limit(1)
        : [],
      item.areaId
        ? db
            .select({ id: areas.id, name: areas.name })
            .from(areas)
            .where(and(eq(areas.id, item.areaId), eq(areas.spaceId, spaceId)))
            .limit(1)
        : [],
      relations("outgoing"),
      relations("incoming"),
      edition
        ? db.select({ total: count() }).from(items).where(eq(items.editionId, edition.id))
        : [],
    ]);

  return {
    item,
    edition,
    work,
    photos,
    editionCover: editionCovers[0] ?? null,
    workCover: workCovers[0] ?? null,
    area: areaRows[0] ?? null,
    outgoing,
    incoming,
    editionUseCount: useCount[0]?.total ?? 0,
  };
}

/**
 * 删除藏品。它的版本没有别的藏品在用、作品也没有别的版本时，一并删掉。
 * 来自公共目录的版本和作品不归这个空间，留着给别人引用。
 * 图片在数据库里是级联删除的，文件要等事务提交之后再删。
 */
export async function deleteItem(spaceId: string, itemId: string): Promise<void> {
  const files = await db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
      .limit(1);
    if (!item) throw new Error("要删除的藏品不存在");

    const doomed: Media[] = await tx
      .select()
      .from(media)
      .where(eq(media.itemId, item.id));
    await tx.delete(items).where(eq(items.id, item.id));

    if (item.editionId) {
      const editionId = item.editionId;
      const [using] = await tx
        .select({ total: count() })
        .from(items)
        .where(eq(items.editionId, editionId));
      if ((using?.total ?? 0) > 0) return doomed;

      // 只回收归这个空间的版本。公共目录里的版本不能删。
      const [edition] = await tx
        .select()
        .from(editions)
        .where(and(eq(editions.id, editionId), eq(editions.ownerSpaceId, spaceId)))
        .limit(1);
      if (!edition) return doomed;

      doomed.push(
        ...(await tx.select().from(media).where(eq(media.editionId, editionId))),
      );
      await tx.delete(editions).where(eq(editions.id, editionId));

      // 作品归这个空间、而且已经没有版本了才删。作品之间的关系会跟着作品一起级联删除。
      const [left] = await tx
        .select({ total: count() })
        .from(editions)
        .where(eq(editions.workId, edition.workId));
      if ((left?.total ?? 0) === 0) {
        await tx
          .delete(works)
          .where(and(eq(works.id, edition.workId), eq(works.ownerSpaceId, spaceId)));
      }
    }

    return doomed;
  });

  await deleteMediaFiles(files);
}
