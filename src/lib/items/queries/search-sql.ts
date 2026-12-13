import "server-only";
// 把解析后的搜索词（../search.ts）翻译成 PostgreSQL 条件与匹配相关度分档。只能在服务器端使用。
// 作品查询走 work_search_text / work_search_compact 两个不可变函数（迁移 0030），命中对应的 gin_trgm_ops 索引。
import { sql, type SQL } from "drizzle-orm";
import { items, works } from "../../../db/schema.ts";
import { escapeLike } from "../../core/text.ts";
import {
  ACCENT_TO,
  COMPACT_FROM,
  FOLD_FROM,
  type ParsedSearchQuery,
  type SearchToken,
} from "../search.ts";

// 与迁移 0030 中 work_search_text / work_search_compact 完全一致的折叠与紧凑化表达式
const foldSql = (expr: SQL): SQL => sql`translate(lower(${expr}), ${FOLD_FROM}, ${ACCENT_TO})`;
const compactSql = (expr: SQL): SQL => sql`translate(lower(${expr}), ${COMPACT_FROM}, ${ACCENT_TO})`;

// 单个词在折叠文本上的匹配条件：主写法 LIKE +（有罗马/阿拉伯数字互通时）对应写法
function tokenMatch(foldedHaystack: SQL, token: SearchToken): SQL {
  const parts: SQL[] = [sql`${foldedHaystack} like ${`%${escapeLike(token.text)}%`}`];
  if (token.roman) {
    // 罗马数字按拉丁词边界匹配，避免 "5"→"v" 误中 "devil"
    parts.push(sql`${foldedHaystack} ~ ${`(^|[^a-z0-9])${token.roman}([^a-z0-9]|$)`}`);
  }
  if (token.arabic) {
    parts.push(sql`${foldedHaystack} like ${`%${escapeLike(token.arabic)}%`}`);
  }
  return parts.length === 1 ? parts[0] : sql`(${sql.join(parts, sql` or `)})`;
}

// 组合多词（AND）与紧凑子串（OR，如 "spiderman" → "Spider-Man"、"gta 6" → "GTA6"）
function buildMatch(foldedHaystack: SQL, compactHaystack: SQL, parsed: ParsedSearchQuery): SQL {
  const allTokens = sql`(${sql.join(
    parsed.tokens.map((tok) => tokenMatch(foldedHaystack, tok)),
    sql` and `,
  )})`;
  if (parsed.compactQuery === null) return allTokens;
  return sql`(${allTokens} or ${compactHaystack} like ${`%${escapeLike(parsed.compactQuery)}%`})`;
}

// 指向迁移 0030 的两个不可变函数，便于 PostgreSQL 走 works_search_text_trgm_idx / works_search_compact_trgm_idx
const workSearchText = () => sql`work_search_text(${works.title}, ${works.chineseName}, ${works.aliases})`;
const workSearchCompact = () => sql`work_search_compact(${works.title}, ${works.chineseName}, ${works.aliases})`;

/** 作品按标题、中文名、别名匹配的条件（录入联想用）。 */
export function workSearchMatch(parsed: ParsedSearchQuery): SQL {
  return buildMatch(workSearchText(), workSearchCompact(), parsed);
}

// 紧凑文本等于任一精确键（支持阿拉伯↔罗马数字变体）
const equalsAny = (expr: SQL, keys: readonly string[]): SQL =>
  keys.length === 1
    ? sql`${expr} = ${keys[0]}`
    : sql`${expr} in (${sql.join(keys.map((key) => sql`${key}`), sql`, `)})`;

// 紧凑文本以任一精确键开头
const startsWithAny = (expr: SQL, keys: readonly string[]): SQL => {
  const checks = keys.map((key) => sql`${expr} like ${`${escapeLike(key)}%`}`);
  return checks.length === 1 ? checks[0] : sql`(${sql.join(checks, sql` or `)})`;
};

/**
 * 作品搜索结果的匹配相关度分档（越小越靠前）：
 * - 0：标题、中文名或任一别名与搜索词精确一致（忽略大小写/重音/空白/标点，含数字↔罗马数字互通），
 *      保证搜 "ow2" 时 Overwatch 2 排在 God of War II 前面，搜 "p5" 时 Persona 5 排在含 OP5 的专辑前面；
 * - 1：标题、中文名或任一别名以搜索词开头；
 * - 2：命中名称（多词或子串）；
 * - 3：仅命中基本信息文字字段（作者、艺术家、开发商等）。
 */
export function workMatchRank(parsed: ParsedSearchQuery, nameMatched: SQL): SQL {
  if (parsed.exactKeys.length === 0) {
    return sql<number>`case when ${nameMatched} then 2 else 3 end`;
  }
  const keys = parsed.exactKeys;
  const titleCompact = compactSql(sql`${works.title}`);
  const zhCompact = compactSql(sql`${works.chineseName}`);
  const aliasCompact = compactSql(sql`a`);

  const exact = sql`(
    ${equalsAny(titleCompact, keys)}
    or (${works.chineseName} is not null and ${equalsAny(zhCompact, keys)})
    or (cardinality(${works.aliases}) > 0 and exists (
      select 1 from unnest(${works.aliases}) as a where ${equalsAny(aliasCompact, keys)}
    ))
  )`;
  const prefix = sql`(
    ${startsWithAny(titleCompact, keys)}
    or (${works.chineseName} is not null and ${startsWithAny(zhCompact, keys)})
    or (cardinality(${works.aliases}) > 0 and exists (
      select 1 from unnest(${works.aliases}) as a where ${startsWithAny(aliasCompact, keys)}
    ))
  )`;
  return sql<number>`case when ${exact} then 0 when ${prefix} then 1 when ${nameMatched} then 2 else 3 end`;
}

/** 藏品列表（首页、陈列架、盒子内）按藏品标题与所关联作品的中文名、别名匹配的条件。 */
export function itemSearchMatch(parsed: ParsedSearchQuery): SQL {
  const combined = sql`concat_ws(' ', ${items.title}, ${works.chineseName}, array_to_string(coalesce(${works.aliases}, '{}'::text[]), ' '))`;
  return buildMatch(foldSql(combined), compactSql(combined), parsed);
}

/** 作品层单个文字字段（作者、艺术家、开发商等）的规范化匹配条件，basicMatch 用。 */
export function textFieldMatch(expr: SQL, parsed: ParsedSearchQuery): SQL {
  return buildMatch(foldSql(expr), compactSql(expr), parsed);
}
