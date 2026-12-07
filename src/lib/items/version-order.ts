import { findField, valueLabel } from "../templates/values.ts";
import type { TemplateDef, FieldDef } from "../templates/definition.ts";

// 给一个作品的版本排序：用过的排前面，其次是这个人平时收得多的平台、地区、介质，最后保持原来的先后。
// 还要挑出用来做筛选标签的字段。这里只做计算，服务器和客户端都能用。


/** 排序和筛选要看的那几项。 */
export interface VersionLike {
  // 这个空间里有几件藏品在用这个版本
  itemCount: number;
  editionAttributes: Record<string, unknown>;
}

/** 某个字段在这个空间的藏品里出现过几次。 */
export interface Preference {
  field: FieldDef;
  counts: ReadonlyMap<string, number>;
}

/** 一个版本在某个字段上的取值：多选的是数组，其余是一项。没填时是空的。 */
export function valuesOf(field: FieldDef, attributes: Record<string, unknown>): string[] {
  const value = attributes[field.key];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" && value !== "" ? [value] : [];
}

/**
 * 把版本排好序：先用过的；再逐个偏好字段，这个空间里收得多的取值在前（游戏先比平台、再比地区）；
 * 都一样时保持原来的先后。
 */
export function sortVersions<T extends VersionLike>(
  versions: readonly T[],
  preferences: readonly Preference[],
): T[] {
  // 每个版本在每个偏好字段上的分量：它在这个字段上的取值里，收得最多的那个有几件
  const weight = (version: VersionLike) =>
    preferences.map(({ field, counts }) =>
      Math.max(0, ...valuesOf(field, version.editionAttributes).map((value) => counts.get(value) ?? 0)),
    );
  return versions
    .map((version, index) => ({ version, index, weight: weight(version) }))
    .sort((a, b) => {
      if (a.version.itemCount !== b.version.itemCount) return b.version.itemCount - a.version.itemCount;
      for (const [mine, theirs] of a.weight.map((mine, i) => [mine, b.weight[i]] as const)) {
        if (mine !== theirs) return theirs - mine;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.version);
}

/** 模板的 preference 里列的字段（见 src/lib/templates/definition.ts），只算版本层上真有的那些。 */
export function preferenceFields(template: TemplateDef): FieldDef[] {
  return (template.preference ?? [])
    .map((key) => findField(template, "edition", key))
    .filter((field): field is FieldDef => field !== undefined);
}

/**
 * 版本多的时候用它来筛：偏好字段里第一个有候选项的（游戏的平台、唱片的介质）。
 * 没有这样的字段时不筛。
 */
export function filterField(category: TemplateDef): FieldDef | undefined {
  return preferenceFields(category).find((field) => field.options?.length);
}

/** 筛选标签：这些版本在这个字段上有哪些取值，照第一次出现的先后。 */
export function filterChoices(
  field: FieldDef,
  versions: readonly VersionLike[],
): { value: string; label: string }[] {
  const choices = new Map<string, string>();
  for (const version of versions) {
    for (const value of valuesOf(field, version.editionAttributes)) {
      if (!choices.has(value)) choices.set(value, valueLabel(field, value));
    }
  }
  return [...choices].map(([value, label]) => ({ value, label }));
}

/** 这个版本在筛选字段上有没有这个取值。 */
export function matchesFilter(field: FieldDef, version: VersionLike, value: string | null): boolean {
  return value === null || valuesOf(field, version.editionAttributes).includes(value);
}
