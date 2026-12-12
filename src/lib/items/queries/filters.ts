import "server-only";
// 按网址上的参数读出这一页的筛选条件（怎么读见 items/filters.ts 的 parseFilters），连同筛选栏要用的类别和标签。
// 只能在服务器端使用。
import { listCategories } from "../../categories/queries.ts";
import type { SearchParams } from "../../core/url.ts";
import { isFiltered, parseFilters } from "../filters.ts";
import { listTemplates } from "../../templates/queries.ts";
import { TemplateSet } from "../../templates/model.ts";
import { listUsedTags } from "../../tags/queries.ts";

/**
 * 读出这一页的筛选条件。类别和标签要对着这个空间能用的清单来认，模板里的字段要对着模板来认，
 * 所以先把这三样查出来。调用方已经认过登录了。
 */
export async function readFilters(spaceId: string, params: SearchParams) {
  const [categories, templates, tags] = await Promise.all([
    listCategories(spaceId),
    listTemplates(spaceId),
    listUsedTags(spaceId),
  ]);
  const filters = parseFilters(params, categories, new TemplateSet(templates));
  return { categories, tags, filters, filtered: isFiltered(filters) };
}
