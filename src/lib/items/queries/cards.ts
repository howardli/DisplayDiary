import "server-only";
// 藏品的列表：一页卡片，按筛选条件和排序给出。首页、陈列架、盒子里的列表都用它。只能在服务器端使用。
import { and, asc, count, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { byTitle } from "../../../db/helpers.ts";
import { db } from "../../../db/index.ts";
import {
  categories,
  editions,
  itemShares,
  itemTags,
  items,
  media,
  tags,
  works,
} from "../../../db/schema.ts";
import { TemplateSet } from "../../templates/model.ts";
import { listTemplates } from "../../templates/queries.ts";
import { toCard } from "../card-view.ts";
import { parseSearchQuery } from "../search.ts";
import { PAGE_SIZE, type CardCover, type ItemFilters, type ItemPage, type SortKey } from "../types.ts";
import { itemSearchMatch } from "./search-sql.ts";
import {
  contains,
  coverEdition,
  coverInfo,
  qualified,
} from "./sql.ts";
import { findField } from "../../templates/values.ts";

// 藏品所在类别用的模板。每张卡片都要靠它算角标和副标题，用子查询省得再连一张表
const categoryTemplateId = sql<string | null>`(
  select ${qualified(categories, "template_id")} from ${categories}
  where ${qualified(categories, "id")} = ${qualified(items, "category")}
)`.as("category_template_id");

// 卡片需要的数据。
const cardColumns = {
  id: items.id,
  title: items.title,
  category: items.category,
  categoryTemplateId,
  lostAt: items.lostAt,
  // 放在哪个盒子里。盒子的查询（areas/queries.ts）靠它分清是哪个盒子的
  areaId: items.areaId,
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
  // 正分享着的，卡片上标出来
  shared: sql<boolean>`exists (
    select 1 from ${itemShares} where ${itemShares.itemId} = ${items.id}
  )`.as("shared"),
};

// 卡片要带上版本和作品的信息，所以连上这两张表。盒子的查询（areas/queries.ts）也用它。
export const cardQuery = () =>
  db
    .select(cardColumns)
    .from(items)
    .leftJoin(editions, eq(items.editionId, editions.id))
    .leftJoin(works, eq(editions.workId, works.id));

/** 按排序方式排出先后（末尾带 id 兜底，避免同名或同时段条目跨页翻页时重复或漏行）。 */
export function sortItems(sort: SortKey): SQL[] {
  if (sort === "title") return [byTitle(items.title), asc(items.id)];
  if (sort === "acquired") {
    return [sql`${items.acquiredAt} desc nulls last`, desc(items.createdAt), asc(items.id)];
  }
  return [desc(items.createdAt), asc(items.id)];
}

/**
 * 一页藏品，按筛选条件和排序给出卡片需要的数据。
 * inArea 限定在一个盒子（或一组盒子，比如盒子连同它下面的所有子盒子）里找：
 * null 是还没放进任何盒子的那些，不传就是全部藏品。
 */
export async function listItems(
  spaceId: string,
  filters: ItemFilters,
  inArea?: string | readonly string[] | null,
): Promise<ItemPage> {
  // 模板里的字段的筛选要按这个类别用的模板来认
  const template = filters.template;
  // 卡片上的角标和副标题也要按模板算
  const templates = new TemplateSet(await listTemplates(spaceId));

  const where: SQL[] = [eq(items.spaceId, spaceId)];
  if (inArea !== undefined) {
    if (inArea === null) {
      where.push(isNull(items.areaId));
    } else if (typeof inArea === "string") {
      where.push(eq(items.areaId, inArea));
    } else {
      where.push(
        inArea.length === 0
          ? sql`false`
          : inArea.length === 1
            ? eq(items.areaId, inArea[0])
            : inArray(items.areaId, [...inArea]),
      );
    }
  }
  // 作品层、版本层的筛选要连上这两张表，所以单独收在一起。
  const editionWhere: SQL[] = [];
  const workWhere: SQL[] = [];

  if (filters.category) where.push(eq(items.category, filters.category));
  if (filters.q) {
    const parsed = parseSearchQuery(filters.q);
    if (parsed.tokens.length > 0) {
      // 自己填的标题里有，或者所用作品的中文名、别名里有（支持多词、重音折叠、标点/空格容错与罗马数字互通）。
      where.push(itemSearchMatch(parsed));
    }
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
    where.push(contains(items.attributes, { format: filters.format }));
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
