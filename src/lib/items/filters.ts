// 把网址上的查询参数和筛选条件互相转换。服务器页面和筛选栏共用。
import type { CategoryInfo } from "../categories/model.ts";
import type { TemplateSet } from "../templates/model.ts";
import { cleanTagName } from "../tags/normalize.ts";
import type {
  AttributeFilter,
  ItemFilters,
  SortKey,
} from "./types.ts";
import { findField, isFormat } from "../templates/values.ts";
import type { Format } from "../templates/definition.ts";

export type SearchParams = Record<string, string | string[] | undefined>;

// 拼网址时页码是数字，所以允许的值比 SearchParams 多一种
export type UrlParams = Record<string, string | string[] | number | undefined | null>;

const SORT_KEYS: readonly SortKey[] = ["recent", "acquired", "title"];
const FILTER_LAYERS = ["work", "edition", "item"] as const;

/** 搜索的关键词最多这么长。网址上的先截短，联想时发给服务器的也一样（见 queries/lookup.ts 的 lookupWorks）。 */
export const QUERY_MAX = 100;

/** 网址上的一个参数：同名给了几个时取第一个。 */
export const firstParam = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/**
 * 从网址的查询参数里读出筛选条件。
 * 写法的约定是：work.字段名、edition.字段名 和 item.字段名 表示模板里某一层字段的筛选，tag 是标签。
 * 类别只认这个空间能用的那几个，不认识的参数一律忽略。
 * 类别相关的筛选要按它用的模板来认，所以要把这个空间的模板一起给进来。
 */
export function parseFilters(
  params: SearchParams,
  categories: readonly Pick<CategoryInfo, "id" | "templateId">[],
  templates: TemplateSet,
): ItemFilters {
  const q = firstParam(params.q)?.trim().slice(0, QUERY_MAX) || undefined;

  const category = categories.find((item) => item.id === firstParam(params.category));
  const template = category ? templates.def(category.templateId) : undefined;

  const formatValue = firstParam(params.format);
  const format: Format | undefined =
    isFormat(formatValue) && (!category || template?.hasFormat)
      ? formatValue
      : undefined;

  const sortValue = firstParam(params.sort);
  const sort: SortKey =
    sortValue && SORT_KEYS.includes(sortValue as SortKey)
      ? (sortValue as SortKey)
      : "recent";

  const pageNumber = Number(firstParam(params.page));
  const page =
    Number.isInteger(pageNumber) && pageNumber > 1
      ? Math.min(pageNumber, 1000)
      : 1;

  const attributes: AttributeFilter[] = [];
  if (category && template) {
    for (const layer of FILTER_LAYERS) {
      for (const [key, value] of Object.entries(params)) {
        if (!key.startsWith(`${layer}.`)) continue;
        const fieldKey = key.slice(layer.length + 1);
        const single = firstParam(value)?.slice(0, 100);
        // 只认这个类别里可以筛选的字段
        const field = findField(template, layer, fieldKey, format);
        if (field?.filterable && single) {
          attributes.push({ layer, key: fieldKey, value: single });
        }
      }
    }
  }

  const tag = cleanTagName(firstParam(params.tag) ?? "") || undefined;

  return {
    q,
    category: category?.id,
    template,
    tag,
    format,
    attributes,
    sort,
    page,
  };
}

/** 是不是在搜索或者筛选。只选了排序、翻到了别的页不算。 */
export const isFiltered = (filters: ItemFilters): boolean =>
  Boolean(filters.q || filters.category || filters.tag || filters.format || filters.attributes.length > 0);

/**
 * 把查询参数拼成网址。空值不写进去，第一页也不写页码。
 */
export function buildUrl(basePath: string, params: UrlParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    for (const item of [value].flat()) {
      const text = String(item);
      const isFirstPage = key === "page" && Number(item) === 1;
      if (text !== "" && !isFirstPage) search.append(key, text);
    }
  }
  const path = basePath || "/";
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

/**
 * 在现有参数上做修改，返回新的网址。
 * 值为 null 表示删掉这个参数。换了类别之后，原来类别字段的筛选要一起去掉。
 */
export function changeUrl(
  basePath: string,
  params: SearchParams,
  patch: Record<string, string | number | null>,
  { dropAttributeFilters = false }: { dropAttributeFilters?: boolean } = {},
): string {
  const next: SearchParams = {};
  for (const [key, value] of Object.entries(params)) {
    if (key in patch) continue;
    if (dropAttributeFilters && /^(work|edition|item)\./.test(key)) continue;
    next[key] = value;
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== null) next[key] = String(value);
  }
  return buildUrl(basePath, next);
}
