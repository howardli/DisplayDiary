import "server-only";
// 按打进来的一段字找作品时的两条路，lookup.ts 的 lookupWorks 用。只能在服务器端使用。
// 一是基本信息里的文字：书的作者、唱片的艺术家、游戏的开发商，记在作品层的资料里；
// 二是打的字收拾出来正好是一个 ISBN（见 src/lib/core/isbn.ts）：先按它精确找，对上的排在最前面。
import { and, eq, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { editions, externalIds, works } from "../../../db/schema.ts";
import type { TemplateDef } from "../../templates/definition.ts";
import { ISBN_SOURCE } from "../../core/isbn.ts";
import type { ParsedSearchQuery } from "../search.ts";
import { textFieldMatch } from "./search-sql.ts";
import { visibleToSpace } from "./sql.ts";

/**
 * 按基本信息找的条件：作品是按这些模板里的一种记的，而且它作品层文字字段的某一项里含有这段字。
 * 书的作者、唱片的艺术家、游戏的开发商都是这样找到的；自己建的模板也一样，看它作品层的文字字段。
 * 字段存在 jsonb 里，没有索引：和名字那两个条件写在同一个“或者”里，扫的还是同一遍，只是每一行多比一项。
 * 这些模板的作品层一个文字字段都没有时是 undefined。
 */
export function basicMatch(
  templates: readonly TemplateDef[],
  parsed: ParsedSearchQuery,
): SQL | undefined {
  if (parsed.tokens.length === 0) return undefined;
  const fields = templates
    .map((template) => ({
      templateId: template.id,
      keys: template.work.filter((field) => field.kind === "text").map((field) => field.key),
    }))
    .filter((group) => group.keys.length > 0);
  if (fields.length === 0) return undefined;
  return or(
    ...fields.map(({ templateId, keys }) =>
      and(
        eq(works.templateId, templateId),
        or(
          ...keys.map((key) =>
            and(
              sql`${works.attributes} ? ${key}`,
              textFieldMatch(sql`${works.attributes} ->> ${key}`, parsed),
            ),
          ),
        ),
      ),
    ),
  );
}

/** ISBN 是这一版的那个版本，连同它属于的作品。 */
export interface IsbnEdition {
  workId: string;
  editionId: string;
}

/**
 * ISBN 是这一版的那些版本，连同它们的作品。isbn 是收拾过的写法（见 normalizeIsbn）。两处各找一遍：
 * - 目录里的书记在外部编号上，来源是 isbn，有索引；
 * - 自己填的记在版本的资料里（书籍模板的 ISBN 字段），没有索引，好在把整张版本表扫一遍也只要十来毫秒，
 *   而且只有打的是 ISBN 才走到这儿。
 * 只找这个空间能用的：目录里的版本，和这个空间自己填的。记着的、填着的写法可能带着连字符，去掉分隔符再比。
 * templateIds 限定在哪几个模板里找，excludeId 是不列的那个作品：和按名字、基本信息找的那一批用的是同一个条件。
 * 目录里的排在前面。
 */
export async function editionsByIsbn(
  spaceId: string,
  isbn: string,
  { templateIds, excludeId }: { templateIds?: readonly string[]; excludeId?: string } = {},
): Promise<IsbnEdition[]> {
  const keys = { workId: editions.workId, editionId: editions.id };
  const common = [
    visibleToSpace(spaceId),
    templateIds?.length ? inArray(works.templateId, [...templateIds]) : undefined,
    excludeId ? ne(works.id, excludeId) : undefined,
  ];
  const [catalog, own] = await Promise.all([
    db
      .select(keys)
      .from(externalIds)
      .innerJoin(editions, eq(editions.id, externalIds.editionId))
      .innerJoin(works, eq(editions.workId, works.id))
      .where(
        and(
          eq(externalIds.source, ISBN_SOURCE),
          // 外部编号上记的一般就是去掉分隔符的写法；带着连字符的也认
          sql`replace(${externalIds.externalId}, '-', '') = ${isbn}`,
          isNull(editions.ownerSpaceId),
          ...common,
        ),
      ),
    db
      .select(keys)
      .from(editions)
      .innerJoin(works, eq(editions.workId, works.id))
      .where(
        and(
          eq(editions.ownerSpaceId, spaceId),
          // 自己填的什么写法都有：只留下数字和末尾的 X 再比，同 normalizeIsbn
          sql`regexp_replace(upper(${editions.attributes} ->> 'isbn'), '[^0-9X]', '', 'g') = ${isbn}`,
          ...common,
        ),
      ),
  ]);
  return [...catalog, ...own];
}
