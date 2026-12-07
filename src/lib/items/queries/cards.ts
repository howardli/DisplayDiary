import "server-only";
// 藏品的列表：一页卡片，按筛选条件和排序给出。首页、陈列架、盒子里的列表都用它。只能在服务器端使用。
import { and, count, desc, eq, ilike, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { categories, editions, itemTags, items, media, tags, works } from "../../../db/schema.ts";
import { slotRatioFor } from "../../images/layout.ts";
import { TemplateSet } from "../../templates/model.ts";
import { listTemplates } from "../../templates/queries.ts";
import { PAGE_SIZE, type CardCover, type ItemCard, type ItemFilters, type ItemPage, type SortKey } from "../types.ts";
import {
  aliasText,
  byTitle,
  contains,
  coverEdition,
  coverInfo,
  escapeLike,
  qualified,
} from "./sql.ts";
import { badgeLabels, findField, isFormat, subtitleLabel } from "../../templates/values.ts";
import type { Format } from "../../templates/definition.ts";

// 藏品所在类别用的模板。每张卡片都要靠它算角标和副标题，用子查询省得再连一张表
const categoryTemplateId = sql<string | null>`(
  select ${qualified(categories, "template_id")} from ${categories}
  where ${qualified(categories, "id")} = ${qualified(items, "category")}
)`.as("category_template_id");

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

/** 查出来的一行变成一张卡片：角标、副标题按类别用的模板算。 */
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

// 卡片要带上版本和作品的信息，所以连上这两张表。盒子的查询也要用，所以导出。
export const cardQuery = () =>
  db
    .select(cardColumns)
    .from(items)
    .leftJoin(editions, eq(items.editionId, editions.id))
    .leftJoin(works, eq(editions.workId, works.id));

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
