// 联想列表的一行是怎么找到的：名字对不上、是按基本信息里的哪一项找到的（见 queries/lookup.ts）。只比文字，不连数据库。
import type { TemplateDef } from "../templates/definition.ts";
import { workNames, type WorkNames } from "../works/names.ts";
import { matchesSearchText, parseSearchQuery } from "./search.ts";

/**
 * 打的字对上了它基本信息里的哪一项：书的作者、唱片的艺术家、游戏的开发商这些，也就是模板里作品层的文字字段。
 * 名字（标题、中文名、别名）对得上的，看一眼就知道是按什么找到的，给 undefined；
 * 对不上时给出“作者：鲁迅”这样的一句，哪一项都对不上时也是 undefined。
 * 匹配规则与 queries/search-sql.ts 完全一致（多词、重音折叠、撇号/标点容错与罗马数字互通）。
 */
export function matchedBasic(
  template: TemplateDef | undefined,
  work: WorkNames & { title: string; attributes: Record<string, unknown> },
  query: string,
): string | undefined {
  const parsed = parseSearchQuery(query);
  if (parsed.tokens.length === 0) return undefined;
  const combinedNames = [work.title, ...workNames(work)].join(" ");
  if (matchesSearchText(combinedNames, parsed)) {
    return undefined;
  }
  for (const field of template?.work ?? []) {
    if (field.kind !== "text") continue;
    const value = work.attributes[field.key];
    if (typeof value === "string" && matchesSearchText(value, parsed)) {
      return `${field.label}：${value}`;
    }
  }
  return undefined;
}
