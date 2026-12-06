// 藏品的查询和删除。只能在服务器端使用。
import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias, type AnyPgColumn, type PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  areas,
  categories,
  editions,
  itemTags,
  items,
  media,
  tags,
  type Area,
  type Edition,
  type Item,
  type Media,
  type Tag,
  type Work,
  works,
  workRelations,
} from "@/db/schema";
import { findCategory } from "@/lib/categories/queries";
import type { CategoryInfo } from "@/lib/categories/model";
import { slotRatioFor } from "@/lib/images/layout";
import { TemplateSet, templateOf } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";
import {
  badgeLabels,
  editionSummary,
  findField,
  isFormat,
  subtitleLabel,
  type TemplateDef,
  type FieldDef,
  type Format,
} from "@/lib/templates/registry";
import { deleteMediaFiles, listPhotos } from "@/lib/media/queries";
import { pruneUnusedTags, tagsForItem } from "@/lib/tags/queries";
import { workNames } from "@/lib/catalog/names";
import type { Attributes } from "@/lib/templates/validation";
import {
  chunkSpellings,
  sameAttributes,
  sameThing,
  titleChunks,
  type ThingLike,
} from "./same-thing";
import { sortVersions, valuesOf, type Preference } from "@/lib/items/version-order";
import { sourceOf, type Source } from "@/lib/items/source";
import {
  PAGE_SIZE,
  type CardCover,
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

// 作品的中文名和别名拼成一串。搜索时按它也找一遍，所以条件写的是“标题或者别名”。
// 这两列上没有索引（见 src/db/schema.ts 里 works 的 aliases），每次都是整张表扫。
const aliasText = () =>
  sql`concat_ws(' ', ${qualified(works, "chinese_name")}, array_to_string(${qualified(works, "aliases")}, ' '))`;

// 一张封面的编号：挂在某个版本上的。封面只属于版本，作品自己不存封面。
const coverId = (editionId: SQL) =>
  sql<string | null>`(
    select ${qualified(media, "id")} from ${media}
    where ${qualified(media, "edition_id")} = ${editionId}
    limit 1
  )`;

/**
 * 给一个作品显示图时用哪个版本的封面：它最早的那个有封面的版本。
 * 作品自己不存封面——封面是某一次发行的图，是版本层的资料（见 src/db/schema.ts 里 media 的注释）——所以每次显示时从它的版本里取。
 * 只看作品自己的版本：公共目录里的作品看公共目录里的版本，别人自己在这个作品下录的版本不算。
 */
const coverEdition = (workId: SQL, ownerId: SQL) =>
  sql<string | null>`(
    select e.id from editions e
    where e.work_id = ${workId}
      and (e.owner_space_id is null or e.owner_space_id = ${ownerId})
      and exists (select 1 from media m where m.edition_id = e.id)
    order by e.created_at, e.id
    limit 1
  )`;

// 一个作品的图：上面那个版本的封面
const workCoverId = (workId: SQL, ownerId: SQL) => coverId(coverEdition(workId, ownerId));

/**
 * 一张封面的编号和它自己的像素尺寸，挂在谁身上由 where 决定。
 * 列表里的卡片要按封面的真实比例来排，所以光有编号不够。
 * 取成一个对象：编号、宽、高一次查出来，外面 coalesce 起来也只用一列。
 */
const coverInfo = (where: SQL, order: SQL[] = []) =>
  sql<CardCover | null>`(
    select jsonb_build_object(
      'id', ${qualified(media, "id")},
      'width', ${qualified(media, "width")},
      'height', ${qualified(media, "height")},
      'originalIsMedium', ${qualified(media, "original_key")} = ${qualified(media, "medium_key")}
    )
    from ${media}
    where ${where}
    ${order.length > 0 ? sql`order by ${sql.join(order, sql`, `)}` : sql``}
    limit 1
  )`;

// 藏品所在类别用的模板。每张卡片都要靠它算角标和副标题，用子查询省得再连一张表
const categoryTemplateId = sql<string | null>`(
  select ${qualified(categories, "template_id")} from ${categories}
  where ${qualified(categories, "id")} = ${qualified(items, "category")}
)`.as("category_template_id");

// 类别字段都存在 jsonb 里，统一用“包含”来判断：
// 数组字段看是否包含这一项，单值字段看是否相等。
const contains = (column: AnyPgColumn, value: object) =>
  sql`${column} @> ${JSON.stringify(value)}::jsonb`;

// 卡片需要的数据。盒子的查询也要用，所以导出。
export const cardColumns = {
  id: items.id,
  title: items.title,
  category: items.category,
  categoryTemplateId,
  createdAt: items.createdAt,
  acquiredAt: items.acquiredAt,
  lostAt: items.lostAt,
  editionAttributes: editions.attributes,
  // 副标题记在作品层的模板（版本层没有字段的那些）要用到
  workAttributes: works.attributes,
  // 作品的中文名和别名，显示在标题下面
  workChineseName: works.chineseName,
  workAliases: works.aliases,
  // 封面：藏品的主图（有照片时是排在最前面的那张），没有照片时是版本的官方封面，版本没有再用作品的图
  // （这个作品最早的那个有封面的版本上的，见 coverEdition）
  cover: sql<CardCover | null>`coalesce(
    ${coverInfo(eq(qualified(media, "item_id"), qualified(items, "id")), [
      sql`${qualified(media, "is_cover")} desc`,
      sql`${qualified(media, "sort_order")} asc`,
    ])},
    ${coverInfo(eq(qualified(media, "edition_id"), qualified(editions, "id")))},
    ${coverInfo(
      eq(
        qualified(media, "edition_id"),
        coverEdition(qualified(editions, "work_id"), qualified(works, "owner_space_id")),
      ),
    )}
  )`.as("cover"),
  photoCount: sql<number>`(
    select count(*)::int from ${media} where ${media.itemId} = ${items.id}
  )`.as("photo_count"),
};

export type CardRow = {
  id: string;
  title: string;
  category: string;
  // 藏品所在类别用的模板。有藏品在用的类别不能删，所以总有值
  categoryTemplateId: string | null;
  createdAt: Date;
  acquiredAt: string | null;
  lostAt: string | null;
  editionAttributes: Record<string, unknown> | null;
  workAttributes: Record<string, unknown> | null;
  workChineseName: string | null;
  workAliases: string[] | null;
  cover: CardCover | null;
  photoCount: number;
};

export function toCard(row: CardRow, templates: TemplateSet): ItemCard {
  const template = templates.def(row.categoryTemplateId);
  const attributes = row.editionAttributes;
  const format: Format | null = isFormat(attributes?.format)
    ? attributes.format
    : null;
  return {
    id: row.id,
    title: row.title,
    // 自由添加的藏品没有作品，也就没有中文名和别名。卡片窄，名字只放前两个：中文名和最常用的那个别名
    chineseName: row.workChineseName ?? null,
    aliases: row.workAliases?.slice(0, row.workChineseName ? 1 : 2) ?? [],
    category: row.category,
    createdAt: row.createdAt.toISOString(),
    acquiredAt: row.acquiredAt,
    lostAt: row.lostAt,
    // 没有照片的藏品用版本的官方封面，版本没有再用作品的。查询里已经按这个先后取好了
    cover: row.cover ?? null,
    // 栏位的形状跟着类别用的模板走
    slot: slotRatioFor(template?.id),
    photoCount: row.photoCount,
    format,
    badges: template ? badgeLabels(template, attributes) : [],
    subtitle: template ? subtitleLabel(template, row.workAttributes, attributes) : "",
  };
}

// 卡片要带上版本和作品的信息，所以连上这两张表
const cardQuery = () =>
  db
    .select(cardColumns)
    .from(items)
    .leftJoin(editions, eq(items.editionId, editions.id))
    .leftJoin(works, eq(editions.workId, works.id));

/**
 * 按名称排：中文按拼音、英文按字母、不分大小写，不是字符编码的顺序。
 * 规则是一条建的排序规则（迁移 0011），搜索结果、盒子和联想列表都用它，排出来才是一致的。
 */
const byTitle = (column: SQLWrapper | AnyPgColumn) => sql`${column} collate "pinyin"`;

/** 按排序方式排出先后。搜索结果、还没装盒的藏品和选了自动排序的盒子都用这个。 */
export function sortItems(sort: SortKey): SQL[] {
  if (sort === "title") return [byTitle(items.title)];
  if (sort === "acquired") {
    return [sql`${items.acquiredAt} desc nulls last`, desc(items.createdAt)];
  }
  return [desc(items.createdAt)];
}

/**
 * 一页藏品，按筛选条件和排序给出卡片需要的数据。
 * inArea 限定在一个盒子里找：null 是还没放进任何盒子的那些，不传就是全部藏品。
 */
export async function listItems(
  spaceId: string,
  filters: ItemFilters,
  inArea?: string | null,
): Promise<ItemPage> {
  // 模板里的字段的筛选要按这个类别用的模板来认
  const template = filters.template;
  // 卡片上的角标和副标题也要按模板算
  const templates = new TemplateSet(await listTemplates(spaceId));

  const where: SQL[] = [eq(items.spaceId, spaceId)];
  if (inArea !== undefined) {
    where.push(inArea === null ? isNull(items.areaId) : eq(items.areaId, inArea));
  }
  // 作品层、版本层的筛选要连上这两张表，所以单独收在一起。
  const editionWhere: SQL[] = [];
  const workWhere: SQL[] = [];

  if (filters.category) where.push(eq(items.category, filters.category));
  if (filters.q) {
    const pattern = `%${escapeLike(filters.q)}%`;
    // 自己填的标题里有，或者所用作品的中文名、别名里有。没有作品的藏品这两样是空的，只按标题找
    where.push(sql`(${ilike(items.title, pattern)} or ${ilike(aliasText(), pattern)})`);
  }
  if (filters.tag) {
    // 标签不分大小写
    where.push(sql`exists (
      select 1 from ${itemTags}
      inner join ${tags} on ${tags.id} = ${itemTags.tagId}
      where ${itemTags.itemId} = ${items.id} and lower(${tags.name}) = lower(${filters.tag})
    )`);
  }
  if (filters.format) {
    editionWhere.push(contains(editions.attributes, { format: filters.format }));
  }
  for (const { layer, key, value } of filters.attributes) {
    // 只认这个模板里可以筛选的字段
    const field = template && findField(template, layer, key, filters.format);
    if (!field) continue;
    const expected = { [key]: field.kind === "multiselect" ? [value] : value };
    const attributes =
      layer === "work" ? works.attributes : layer === "edition" ? editions.attributes : items.attributes;
    (layer === "item" ? where : layer === "edition" ? editionWhere : workWhere).push(
      contains(attributes, expected),
    );
  }
  // 作品层、版本层的筛选要经版本连到作品上。没有版本的藏品不可能满足这两层的筛选
  if (editionWhere.length > 0 || workWhere.length > 0) {
    where.push(sql`${items.editionId} = ${editions.id}`, ...editionWhere);
  }
  if (workWhere.length > 0) {
    where.push(sql`${editions.workId} = ${works.id}`, ...workWhere);
  }

  const [rows, totals] = await Promise.all([
    cardQuery()
      .where(and(...where))
      .orderBy(...sortItems(filters.sort))
      .limit(PAGE_SIZE)
      .offset((filters.page - 1) * PAGE_SIZE),
    // 只数总数，不用带上卡片要的那些列
    db.select({ total: count() })
      .from(items)
      .leftJoin(editions, eq(items.editionId, editions.id))
      .leftJoin(works, eq(editions.workId, works.id))
      .where(and(...where)),
  ]);

  const total = totals[0]?.total ?? 0;
  return {
    items: rows.map((row) => toCard(row, templates)),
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
  // 作品的中文名和别名，显示在标题下面
  workChineseName: string | null;
  workAliases: string[];
  // 作品按哪个模板记的
  templateId: string;
  // 这个模板的名字，联想列表里标明是哪一类
  templateName: string;
  // 版本的说明，比如“PS5、Steam · 标准版”。显示用的文字已经在服务器上算好
  summary: string;
  // 已经有几个藏品用了这个版本
  itemCount: number;
  // 这个空间里最近一件用了这个版本的藏品
  latestItemId: string | null;
  // 版本的封面，版本没有时是作品的图（见 coverEdition）
  coverMediaId: string | null;
  // 它所属的作品一共有几个可以选的版本
  siblings: number;
  // 作品的图：它最早的那个有封面的版本上的封面（见 coverEdition），没有时是 null。回到“选版本”那一步时显示它
  workCoverMediaId: string | null;
  // 版本自己的封面，没有时是 null。coverMediaId 在版本没有封面时顶上作品的图，这个不会。
  // 自己填的数字版带着封面时，表单要知道它原来就有，没换的话留着
  ownCoverMediaId: string | null;
  // 版本的来源：目录的只能引用，不能改，也不能换封面；自己填的能改（见 src/lib/items/source.ts）
  source: Source;
  // 作品的来源
  workSource: Source;
}

// 有几个藏品在用这个版本。
const useCount = sql<number>`(
  select count(*)::int from ${items} where ${items.editionId} = ${editions.id}
)`;
// 带上名字的那个，放在查询列表里
const itemCount = useCount.as("item_count");

// 同一张表再取一个别名，子查询里用它数“同一个作品下还有几个版本”。只能配合查询构造器用，直接拼进 sql 会只剩别名
const siblingEditions = alias(editions, "siblings");

// 一个作品最多读这么多个版本。实际用不到这么多，只是不让一次查询没有尽头
const EDITIONS_PER_WORK = 200;

// 版本的封面，版本没有时是作品的图
const workImage = () => workCoverId(qualified(editions, "work_id"), qualified(works, "owner_space_id"));
const lookupCover = sql<string | null>`coalesce(
  ${coverId(qualified(editions, "id"))},
  ${workImage()}
)`.as("lookup_cover_media_id");

// 录入表单和联想列表共用的查询：一个版本连同它的作品、封面和被引用的情况。
// 每个版本的说明（比如“PS5 · 标准版”）要按它的模板算，所以要把这个空间的模板给进来。
async function editionRows(
  spaceId: string,
  where: SQL[],
  orderBy: SQL[],
  limit: number,
  templates: TemplateSet,
): Promise<EditionLookup[]> {
  const rows = await db
    .select({
      editionId: editions.id,
      editionAttributes: editions.attributes,
      workId: works.id,
      workTitle: works.title,
      workAttributes: works.attributes,
      workChineseName: works.chineseName,
      workAliases: works.aliases,
      templateId: works.templateId,
      itemCount,
      latestItemId: sql<string | null>`(
        select ${qualified(items, "id")} from ${items}
        where ${items.editionId} = ${editions.id} and ${items.spaceId} = ${spaceId}
        order by ${items.createdAt} desc
        limit 1
      )`,
      coverMediaId: lookupCover,
      workCoverMediaId: workImage().as("work_cover_media_id"),
      // 版本自己的封面。只能配合查询构造器用，直接拼进 sql 会只剩别名
      ownCoverMediaId: coverId(qualified(editions, "id")).as("own_cover_media_id"),
      // 同一个作品下、这个空间能选的版本有几个。子查询里要再读一次 editions，所以给它起个别名
      siblings: sql<number>`(${db
        .select({ total: sql<number>`count(*)::int` })
        .from(siblingEditions)
        .where(
          and(
            eq(siblingEditions.workId, editions.workId),
            or(eq(siblingEditions.ownerSpaceId, spaceId), isNull(siblingEditions.ownerSpaceId)),
          ),
        )
        .getSQL()})`.as("siblings"),
      workOwnerId: works.ownerSpaceId,
      editionOwnerId: editions.ownerSpaceId,
    })
    .from(editions)
    .innerJoin(works, eq(editions.workId, works.id))
    .where(and(...where))
    .orderBy(...orderBy)
    .limit(limit);

  return rows.map((row) => {
    const template = templates.get(row.templateId);
    const attributes = row.editionAttributes ?? {};
    return {
      editionId: row.editionId,
      editionAttributes: attributes,
      workId: row.workId,
      workTitle: row.workTitle,
      workAttributes: row.workAttributes ?? {},
      workChineseName: row.workChineseName ?? null,
      workAliases: row.workAliases ?? [],
      templateId: row.templateId,
      templateName: template?.name ?? "",
      summary: template ? editionSummary(templateOf(template)!, attributes) : "",
      itemCount: row.itemCount,
      latestItemId: row.latestItemId,
      coverMediaId: row.coverMediaId,
      siblings: row.siblings,
      workCoverMediaId: row.workCoverMediaId,
      ownCoverMediaId: row.ownCoverMediaId,
      source: sourceOf(row.editionOwnerId),
      workSource: sourceOf(row.workOwnerId),
    };
  });
}

/** 按编号找一个可以选用的版本。从别处带着版本的编号过来时用，比如从添加页搜到了一个。 */
export async function getEditionForForm(
  spaceId: string,
  editionId: string,
): Promise<EditionLookup | null> {
  const templates = new TemplateSet(await listTemplates(spaceId));
  const [row] = await editionRows(
    spaceId,
    [visibleToSpace(spaceId), editionVisibleToSpace(spaceId), eq(editions.id, editionId)],
    [],
    1,
    templates,
  );
  return row ?? null;
}

// 作品本身，不带版本的情况
interface WorkBase {
  workId: string;
  title: string;
  // 作品的中文名和别名，显示在标题下面。没有中文名的是 null，没有别名的是空数组
  chineseName: string | null;
  aliases: string[];
  // 作品按哪个模板记的
  templateId: string;
  // 模板的名字。跨着所有模板找的时候，联想列表里用它标明是哪一类
  templateName: string;
  // 作品自己填的信息，比如艺术家、作者
  attributes: Record<string, unknown>;
  // 作品的图：它最早的那个有封面的版本上的封面（见 coverEdition），没有时是 null
  coverMediaId: string | null;
  // 东西的来源：目录的只能引用，不能改；自己录的能改
  source: Source;
}

/** 一个作品连同它版本的情况。录入时选它、选它的版本，都要看这些。 */
export interface WorkLookup extends WorkBase {
  // 这个空间里可以选的版本有几个
  editionCount: number;
  // 这个空间里有几件藏品用的是它的版本
  itemCount: number;
  // 只有一个版本时就是它：点一下直接选用
  onlyEdition?: EditionLookup;
}

// 作品连同它的图。这条查询只查作品一张表，所以子查询里的表名、列名都要写全
const workCover = workCoverId(qualified(works, "id"), qualified(works, "owner_space_id"));

async function workRows(
  where: SQL[],
  orderBy: SQL[],
  limit: number,
  templates: TemplateSet,
): Promise<WorkBase[]> {
  const rows = await db
    .select({
      workId: works.id,
      title: works.title,
      chineseName: works.chineseName,
      aliases: works.aliases,
      templateId: works.templateId,
      attributes: works.attributes,
      coverMediaId: workCover.as("cover_media_id"),
      ownerId: works.ownerSpaceId,
    })
    .from(works)
    .where(and(...where))
    .orderBy(...orderBy)
    .limit(limit);
  return rows.map((row) => {
    const { ownerId, ...rest } = row;
    return {
      ...rest,
      templateName: templates.get(row.templateId)?.name ?? "",
      attributes: row.attributes ?? {},
      chineseName: row.chineseName ?? null,
      aliases: row.aliases ?? [],
      source: sourceOf(ownerId),
    };
  });
}

/**
 * 这些作品连同它们的版本：数一数各有几个版本、几件藏品在用；只有一个版本时把它带上，点一下就能选。
 * 有作品就有版本：建作品时一定建版本（没带版本信息的是默认版本），所以每个作品至少数出一个。
 * 顺序和给出的 workIds 一样。where 是挑作品的条件，比如这个空间能不能看到它。
 */
async function withEditions(
  spaceId: string,
  workIds: string[],
  templates: TemplateSet,
  where: SQL[] = [],
): Promise<WorkLookup[]> {
  if (workIds.length === 0) return [];
  const [rows, versions] = await Promise.all([
    workRows([...where, inArray(works.id, workIds)], [], workIds.length, templates),
    editionRows(
      spaceId,
      [inArray(editions.workId, workIds)],
      [asc(editions.createdAt)],
      EDITIONS_PER_WORK,
      templates,
    ),
  ]);
  const byId = new Map(rows.map((row) => [row.workId, row]));
  const mine = new Map<string, EditionLookup[]>();
  for (const version of versions) {
    const list = mine.get(version.workId);
    if (list) list.push(version);
    else mine.set(version.workId, [version]);
  }

  return workIds.flatMap((workId): WorkLookup[] => {
    const work = byId.get(workId);
    if (!work) return [];
    const list = mine.get(workId) ?? [];
    return [
      {
        ...work,
        editionCount: list.length,
        itemCount: list.reduce((sum, version) => sum + version.itemCount, 0),
        onlyEdition: list.length === 1 ? list[0] : undefined,
      },
    ];
  });
}

/**
 * 按标题找作品，中文名和别名里也找：录入时用来选：只有一个版本的，点一下就选中它；有多个的，进表单再选是哪一个。
 * 选关联作品时也用它。templateIds 限定在哪几个模板里找，不给就在所有作品里找。
 * 自己的藏品用得多的作品在前。其次是热门的：只在一个模板里找时按热度排；跨着几个模板找时（添加页的搜索）
 * 按它在它那个模板里排第几热门排：豆瓣的评价人数和 LaunchBox 的评分数不是一个尺度，直接比热度的话游戏永远排在后面。
 */
export async function lookupWorks(
  spaceId: string,
  query: string,
  { templateIds, excludeId, limit = 8 }: {
    templateIds?: readonly string[];
    excludeId?: string;
    limit?: number;
  } = {},
): Promise<WorkLookup[]> {
  const title = query.trim().slice(0, 100);
  const where: SQL[] = [visibleToSpace(spaceId)];
  if (title) {
    const pattern = `%${escapeLike(title)}%`;
    where.push(sql`(${ilike(works.title, pattern)} or ${ilike(aliasText(), pattern)})`);
  }
  if (templateIds?.length) where.push(inArray(works.templateId, [...templateIds]));
  if (excludeId) where.push(sql`${works.id} <> ${excludeId}`);

  // 用得多是指它的版本里被自己的藏品用得最多的那个
  const used = sql<number>`coalesce(max(${useCount}), 0)`;
  // 在它那个模板里排第几热门。热度的中位数是书四千多、唱片两千多、游戏三个，几个模板之间没法直接比
  const hot = sql<number>`row_number() over (partition by ${works.templateId} order by ${works.popularity} desc nulls last, ${byTitle(works.title)})`;
  const ranked = await db
    .select({ workId: works.id })
    .from(works)
    .leftJoin(editions, and(eq(editions.workId, works.id), editionVisibleToSpace(spaceId)))
    .where(and(...where))
    .groupBy(works.id, works.templateId, works.popularity, works.title)
    .orderBy(
      sql`${used} desc`,
      ...(templateIds && templateIds.length > 1 ? [sql`${hot} asc`] : []),
      sql`${works.popularity} desc nulls last`,
      byTitle(works.title),
    )
    .limit(limit);
  return withEditions(
    spaceId,
    ranked.map((work) => work.workId),
    new TemplateSet(await listTemplates(spaceId)),
  );
}

/** 按编号找一个可以选用的作品，连同它有几个版本。从别处带着作品的编号过来时用，比如从添加页搜到了一个。 */
export async function getWorkForForm(
  spaceId: string,
  workId: string,
): Promise<WorkLookup | null> {
  const templates = new TemplateSet(await listTemplates(spaceId));
  const [row] = await withEditions(spaceId, [workId], templates, [visibleToSpace(spaceId)]);
  return row ?? null;
}

/** 已经录过的同一样东西（见 findSameThing），连同它名下那个资料一模一样的版本。 */
export interface SameThingFound {
  workId: string;
  title: string;
  attributes: Record<string, unknown>;
  // 归不归这个空间：公共目录里的不归，只能引用
  owned: boolean;
  // 它名下这个空间能选的版本里，资料和填的一模一样的那个。没有时是 null
  editionId: string | null;
  editionOwned: boolean;
  editionFormat: Format | null;
}

/** 一样东西名下那个资料一模一样的版本。 */
export interface SameEditionFound {
  editionId: string;
  // 归不归这个空间：目录里的版本不归，只能引用
  owned: boolean;
  format: Format | null;
}

/**
 * 一样东西名下、这个空间能选的版本里，资料和给出的一模一样的那个。没有时是 null。
 * 已经录重了的取先录的那个。在它下面自己填版本时用它：填的和他人的某一版一模一样，就用那一版，不再建一个重复的。
 */
export async function findSameEdition(
  spaceId: string,
  workId: string,
  edition: Attributes,
): Promise<SameEditionFound | null> {
  const versions = await db
    .select({
      id: editions.id,
      attributes: editions.attributes,
      ownerId: editions.ownerSpaceId,
    })
    .from(editions)
    .where(
      and(
        eq(editions.workId, workId),
        or(eq(editions.ownerSpaceId, spaceId), isNull(editions.ownerSpaceId)),
      ),
    )
    .orderBy(asc(editions.createdAt), asc(editions.id));
  const same = versions.find((version) => sameAttributes(version.attributes, edition));
  if (!same) return null;
  return {
    editionId: same.id,
    owned: same.ownerId === spaceId,
    format: isFormat(same.attributes.format) ? same.attributes.format : null,
  };
}

/**
 * 这样东西录过没有：公共目录里的和自己空间里的都算，只在按同一个模板记的作品里找，规矩见 same-thing.ts。
 * 找到了，再看看它名下有没有哪个版本的资料和填的一模一样：有就该直接用那个版本，不再建一个重复的。
 * 先按标题粗筛（走标题上的索引），再按规矩比；填的名字对得上某个作品中文名、别名的也先找出来
 * （手填的是中文的游戏名，目录里的作品记的是英文原名），中文名和别名上没有索引，这一条是整张表扫。
 * 已经录重了的取公共目录里的那个，其次先录的那个。
 */
export async function findSameThing(
  spaceId: string,
  template: TemplateDef,
  thing: ThingLike,
  edition: Attributes,
): Promise<SameThingFound | null> {
  const chunks = titleChunks(thing.title);
  const rows = await db
    .select({
      id: works.id,
      title: works.title,
      attributes: works.attributes,
      ownerId: works.ownerSpaceId,
      chineseName: works.chineseName,
      aliases: works.aliases,
    })
    .from(works)
    .where(
      and(
        eq(works.templateId, template.id),
        visibleToSpace(spaceId),
        or(
          chunks.length > 0
            ? and(
                ...chunks.map((chunk) =>
                  or(
                    ...chunkSpellings(chunk).map((spelling) =>
                      ilike(works.title, `%${escapeLike(spelling)}%`),
                    ),
                  ),
                ),
              )
            : // 标题太短、拆不出能模糊找的一段（“UP”“P.T.”）：只能按整个标题找，不分大小写
              ilike(works.title, escapeLike(thing.title)),
          ilike(aliasText(), `%${escapeLike(thing.title)}%`),
        ),
      ),
    )
    .orderBy(sql`${works.ownerSpaceId} is null desc`, asc(works.createdAt), asc(works.id));
  const work = rows.find((row) =>
    sameThing(template, thing, {
      title: row.title,
      attributes: row.attributes ?? {},
      names: workNames({ chineseName: row.chineseName, aliases: row.aliases ?? [] }),
    }),
  );
  if (!work) return null;

  const same = await findSameEdition(spaceId, work.id, edition);
  return {
    workId: work.id,
    title: work.title,
    attributes: work.attributes,
    owned: work.ownerId === spaceId,
    editionId: same?.editionId ?? null,
    editionOwned: same?.owned ?? false,
    editionFormat: same?.format ?? null,
  };
}

/**
 * 这个人平时收什么样的：各平台、各地区、各介质在这个空间的藏品里各出现过几次。
 * 只看模板的 preference 里列的字段，见 registry.ts。
 */
async function editionPreferences(spaceId: string, template: TemplateDef): Promise<Preference[]> {
  const fields = (template.preference ?? [])
    .map((key) => findField(template, "edition", key))
    .filter((field): field is FieldDef => Boolean(field));
  if (fields.length === 0) return [];

  // 这个人每一件藏品所在的版本
  const rows = await db
    .select({ attributes: editions.attributes })
    .from(items)
    .innerJoin(editions, eq(items.editionId, editions.id))
    .where(eq(items.spaceId, spaceId));
  return fields.map((field) => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      for (const value of valuesOf(field, row.attributes ?? {})) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    }
    return { field, counts };
  });
}

/**
 * 一样东西在这个空间里可以选的全部版本，排好了序：目录里的在前，自己填的在后；
 * 各组里先用过的，再按这个人平时收得多的，最后按录入的先后。
 * 录入时“你手里的是哪一个”那一步用它。
 */
export async function lookupWorkEditions(spaceId: string, workId: string): Promise<EditionLookup[]> {
  const templates = new TemplateSet(await listTemplates(spaceId));
  const rows = await editionRows(
    spaceId,
    [visibleToSpace(spaceId), editionVisibleToSpace(spaceId), eq(editions.workId, workId)],
    [asc(editions.createdAt)],
    EDITIONS_PER_WORK,
    templates,
  );
  const [first] = rows;
  if (!first) return [];
  const template = templates.def(first.templateId);
  const preferences = template ? await editionPreferences(spaceId, template) : [];
  // 目录里的版本是标准资料，排在自己填的前面，一眼分得开
  const catalog = rows.filter((edition) => edition.source === "catalog");
  const own = rows.filter((edition) => edition.source === "own");
  return [...sortVersions(catalog, preferences), ...sortVersions(own, preferences)];
}

export interface WorkRelationView {
  type: string;
  workId: string;
  title: string;
}

export interface ItemDetail {
  item: Item;
  // 所在的类别。万一它已经不在了（正常情况下删不掉有藏品的类别）就是 null
  category: CategoryInfo | null;
  edition: Edition | null;
  work: Work | null;
  photos: Media[];
  tags: Pick<Tag, "id" | "name">[];
  editionCover: Media | null;
  // 给这个作品显示的图：它最早的那个有封面的版本上的封面（见 coverEdition）。版本没有封面时用它
  workCover: Media | null;
  // 放在哪个盒子里，没装盒时是 null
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

  const [
    category,
    photos,
    editionCovers,
    workCovers,
    areaRows,
    outgoing,
    incoming,
    useCount,
    itemTagRows,
  ] = await Promise.all([
      findCategory(spaceId, item.category),
      listPhotos(item.id),
      edition
        ? db.select().from(media).where(eq(media.editionId, edition.id)).limit(1)
        : [],
      work
        ? db
            .select()
            .from(media)
            .where(eq(media.editionId, coverEdition(sql`${work.id}`, sql`${work.ownerSpaceId}`)))
            .limit(1)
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
      tagsForItem(item.id),
    ]);

  return {
    item,
    category,
    // 没有版本的藏品（自由添加的）这两层是空的
    edition: edition ?? null,
    work: work ?? null,
    photos,
    tags: itemTagRows,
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
  // 标签跟着藏品一起没了，没有别的藏品在用的就删掉
  await pruneUnusedTags(spaceId);
}
