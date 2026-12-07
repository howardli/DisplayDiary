// 筛选栏里不依赖界面的那几样计算（见 filter-bar.tsx）：模板里能筛的字段、选了的条件各是什么、切换视图去的地址。
// 纯函数。
import type { CategoryInfo } from "@/lib/categories/model";
import { buildUrl, type SearchParams } from "@/lib/items/filters";
import type { ItemFilters } from "@/lib/items/types";
import type { UsedTag } from "@/lib/tags/types";
import {
  FORMAT_KEY,
  FORMAT_LABELS,
  type Format,
  type TemplateDef,
} from "@/lib/templates/definition";
import { filterableFields } from "@/lib/templates/values";

/** 改网址上的一个参数：新值，或者 null 表示去掉它。 */
export type Patch = Record<string, string | number | null>;

/** 已经选了的一个条件，带着怎么去掉它。 */
export interface ActiveFilter {
  key: string;
  label: string;
  clear: Patch;
}

/** 模板里能在筛选面板里选的一个字段：在哪一层、是哪个字段。 */
export type FilterField = ReturnType<typeof filterableFields>[number];

/** 模板里能筛的字段。版本层的“形态”不单列：它和上面的形态是同一个属性，形态那一排已经能选 */
export function filterFieldsOf(
  template: TemplateDef | undefined,
  format: Format | undefined,
): FilterField[] {
  return template
    ? filterableFields(template, format).filter(
        ({ layer, field }) => !(layer === "edition" && field.key === FORMAT_KEY),
      )
    : [];
}

/** 选中的标签已经没有藏品在用了，比如刚才删掉了一件：也给它留一个选项。没有这样的事时是 undefined。 */
export function missingTagOf(filters: ItemFilters, tags: UsedTag[]): string | undefined {
  return filters.tag && !tags.some((tag) => tag.name === filters.tag) ? filters.tag : undefined;
}

/** 选了的条件（搜索框里的词不算，它就在眼前）。fields 是 filterFieldsOf 给的那几个字段。 */
export function activeFiltersOf(
  filters: ItemFilters,
  categories: Pick<CategoryInfo, "id" | "name">[],
  fields: FilterField[],
): ActiveFilter[] {
  const active: ActiveFilter[] = [];
  if (filters.category) {
    const name = categories.find((item) => item.id === filters.category)?.name;
    active.push({ key: "category", label: name ?? "类别", clear: { category: null } });
  }
  if (filters.tag) active.push({ key: "tag", label: filters.tag, clear: { tag: null } });
  if (filters.format) {
    active.push({ key: "format", label: FORMAT_LABELS[filters.format], clear: { format: null } });
  }
  for (const attribute of filters.attributes) {
    const key = `${attribute.layer}.${attribute.key}`;
    const field = fields.find(
      ({ layer, field }) => layer === attribute.layer && field.key === attribute.key,
    )?.field;
    const option = field?.options?.find((item) => item.value === attribute.value);
    active.push({ key, label: option?.label ?? attribute.value, clear: { [key]: null } });
  }
  return active;
}

/**
 * 切换视图时去的两个地址。
 * pages 是在两页之间切换：网格是首页，陈列架是 /shelf。inPlace 是留在这一页上换排法（盒子里），用网址上的 view 记着是哪一种。
 */
export function viewHrefsOf(
  viewMode: "pages" | "inPlace",
  path: string,
  params: SearchParams,
): { grid: string; shelf: string } {
  return (
    viewMode === "pages"
      ? { grid: buildUrl("/", params), shelf: buildUrl("/shelf", params) }
      : {
          grid: buildUrl(path, { ...params, view: null }),
          shelf: buildUrl(path, { ...params, view: "shelf" }),
        }
  );
}
