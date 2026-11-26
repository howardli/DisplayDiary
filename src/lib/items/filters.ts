// 把网址上的查询参数和筛选条件互相转换。服务器页面和筛选栏共用。
import {
  CATEGORIES,
  findField,
  isFormat,
  type CategoryId,
  type Format,
} from "@/lib/categories/registry";
import type {
  AttributeFilter,
  ItemFilters,
  SortKey,
} from "./types";

export type SearchParams = Record<string, string | string[] | undefined>;

// 拼网址时页码是数字，所以允许的值比 SearchParams 多一种
type UrlParams = Record<string, string | string[] | number | undefined | null>;

const SORT_KEYS: readonly SortKey[] = ["recent", "acquired", "title"];
const FILTER_LAYERS = ["edition", "item"] as const;

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

/**
 * 从网址的查询参数里读出筛选条件。
 * 写法的约定是：edition.字段名 和 item.字段名 表示类别相关字段的筛选。
 * 不认识的参数一律忽略。
 */
export function parseFilters(params: SearchParams): ItemFilters {
  const q = first(params.q)?.trim().slice(0, 100) || undefined;

  const categoryValue = first(params.category);
  const category: CategoryId | undefined =
    categoryValue && Object.hasOwn(CATEGORIES, categoryValue)
      ? (categoryValue as CategoryId)
      : undefined;

  const formatValue = first(params.format);
  const format: Format | undefined =
    isFormat(formatValue) && (!category || CATEGORIES[category].hasFormat)
      ? formatValue
      : undefined;

  const sortValue = first(params.sort);
  const sort: SortKey =
    sortValue && SORT_KEYS.includes(sortValue as SortKey)
      ? (sortValue as SortKey)
      : "recent";

  const pageNumber = Number(first(params.page));
  const page =
    Number.isInteger(pageNumber) && pageNumber > 1
      ? Math.min(pageNumber, 1000)
      : 1;

  const attributes: AttributeFilter[] = [];
  if (category) {
    for (const layer of FILTER_LAYERS) {
      for (const [key, value] of Object.entries(params)) {
        if (!key.startsWith(`${layer}.`)) continue;
        const fieldKey = key.slice(layer.length + 1);
        const single = first(value)?.slice(0, 100);
        // 只认这个类别里可以筛选的字段
        const field = findField(CATEGORIES[category], layer, fieldKey, format);
        if (field?.filterable && single) {
          attributes.push({ layer, key: fieldKey, value: single });
        }
      }
    }
  }

  return { q, category, format, attributes, sort, page };
}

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
    if (dropAttributeFilters && /^(edition|item)\./.test(key)) continue;
    next[key] = value;
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== null) next[key] = String(value);
  }
  return buildUrl(basePath, next);
}
