// 各个领域查询和写库共用的数据库小工具：唯一约束错误判断、公共或本空间可见条件、拼音排序、重名检查。
// 不依赖数据库连接实例，服务器和脚本都能加载。
import { and, eq, isNull, ne, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { DbExecutor } from "./types.ts";

/** 23505 是 Postgres 的“违反唯一约束”。并发建重名记录时用来识别数据库拦下的那一次。 */
export const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "23505";

/** 23503 是 Postgres 的“违反外键约束”。删被引用记录（ON DELETE RESTRICT）时用来识别数据库拦下的那一次。 */
export const isForeignKeyViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "23503";

/**
 * 公共（或内置）的记录归属为空，谁都能用；自己建的只有这个空间能用。
 * 模板、类别、作品、版本都按同一条规矩认归属。
 */
export const visibleOwner = (column: AnyPgColumn, spaceId: string): SQL =>
  or(isNull(column), eq(column, spaceId))!;

/**
 * 按名称排：中文按拼音、英文按字母、不分大小写，不是字符编码的顺序。
 * 规则是数据库里建的排序规则（迁移 0011），搜索结果、盒子、首页的盒子和联想列表都用它，排出来才是一致的。
 */
export const byTitle = (column: SQLWrapper | AnyPgColumn) => sql`${column} collate "pinyin"`;

/**
 * 在给定的范围（scope）里，是不是已经有一条同名记录（不分大小写）。
 * 盒子、类别、模板的新建和改名都用它查重；改名时传 exceptId 排除自己。
 */
export async function nameTaken(
  executor: DbExecutor,
  table: PgTable,
  {
    scope,
    id,
    name,
    value,
    exceptId,
  }: {
    scope: SQL;
    id: AnyPgColumn;
    name: AnyPgColumn;
    value: string;
    exceptId?: string;
  },
): Promise<boolean> {
  const [row] = await executor
    .select({ id })
    .from(table)
    .where(and(scope, sql`lower(${name}) = lower(${value})`, exceptId ? ne(id, exceptId) : undefined))
    .limit(1);
  return Boolean(row);
}
