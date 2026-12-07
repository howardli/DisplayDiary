import "server-only";
// 查询藏品、作品、版本时几段共用的 SQL：哪些是这个空间能看到的，封面怎么取，搜索怎么拼。只能在服务器端使用。
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { editions, media, works } from "../../../db/schema.ts";
import type { CardCover } from "../types.ts";

// LIKE 的模式里这几个字符各有各的意思，要按原样找它们时得先转义
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

// 归这个空间的作品，或者公共目录里的作品。公共目录不归任何空间，所有空间都能引用。
export const visibleToSpace = (spaceId: string) =>
  sql`(${works.ownerSpaceId} = ${spaceId} or ${works.ownerSpaceId} is null)`;
export const editionVisibleToSpace = (spaceId: string) =>
  sql`(${editions.ownerSpaceId} = ${spaceId} or ${editions.ownerSpaceId} is null)`;

// 带表名的列。查询构造器只查一张表时不给列名加表名，连写在查询列表里的子查询也不加，
// 所以子查询里“另一张表的列”要在这里把表名写死，否则条件会变成 media 自己的两列相比较，永远查不到封面。
export const qualified = (table: PgTable, column: string) =>
  sql`${table}.${sql.identifier(column)}`;

// 作品的中文名和别名拼成一串。搜索时按它也找一遍，所以条件写的是“标题或者别名”。
// 这两列上没有索引（见 src/db/schema.ts 里 works 的 aliases），每次都是整张表扫。
export const aliasText = () =>
  sql`concat_ws(' ', ${qualified(works, "chinese_name")}, array_to_string(${qualified(works, "aliases")}, ' '))`;

// 一张封面的编号：挂在某个版本上的。封面只属于版本，作品自己不存封面。
export const coverId = (editionId: SQL) =>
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
export const coverEdition = (workId: SQL, ownerId: SQL) =>
  sql<string | null>`(
    select e.id from editions e
    where e.work_id = ${workId}
      and (e.owner_space_id is null or e.owner_space_id = ${ownerId})
      and exists (select 1 from media m where m.edition_id = e.id)
    order by e.created_at, e.id
    limit 1
  )`;

// 一个作品的图：上面那个版本的封面
export const workCoverId = (workId: SQL, ownerId: SQL) => coverId(coverEdition(workId, ownerId));

/**
 * 一张封面的编号和它自己的像素尺寸，挂在谁身上由 where 决定。
 * 列表里的卡片要按封面的真实比例来排，所以光有编号不够。
 * 取成一个对象：编号、宽、高一次查出来，外面 coalesce 起来也只用一列。
 */
export const coverInfo = (where: SQL, order: SQL[] = []) =>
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

/**
 * 按名称排：中文按拼音、英文按字母、不分大小写，不是字符编码的顺序。
 * 规则是一条建的排序规则（迁移 0011），搜索结果、盒子和联想列表都用它，排出来才是一致的。
 */
export const byTitle = (column: SQLWrapper | AnyPgColumn) => sql`${column} collate "pinyin"`;
// 类别字段都存在 jsonb 里，统一用“包含”来判断：
// 数组字段看是否包含这一项，单值字段看是否相等。
export const contains = (column: AnyPgColumn, value: object) =>
  sql`${column} @> ${JSON.stringify(value)}::jsonb`;
