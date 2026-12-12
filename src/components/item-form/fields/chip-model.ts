// 标签、候选项、多选字段的纯计算（不依赖 React）：逗号拆分、去重上限、输入补全和自定义项判断。
// 给 chips-input.tsx、tag-input.tsx、multi-select.tsx 共用。
import { cleanTagName, MAX_TAGS } from "@/lib/tags/normalize";
import type { Option } from "@/lib/templates/definition";
import { OPTION_MAX } from "@/lib/templates/fields";

/**
 * 把用户输入的一段文字（可含中英文逗号分隔的多项）追加进现有列表：
 * 去首尾空白、忽略空项和超过 OPTION_MAX 的项、去重、不超过 max 项。
 */
export function appendChips(existing: readonly string[], raw: string, max: number): string[] {
  const parts = raw
    .split(/[,，]/)
    .map((part) => part.trim())
    .filter((part) => part !== "" && part.length <= OPTION_MAX);
  const next = [...existing];
  for (const part of parts) {
    if (next.length >= max) break;
    if (!next.includes(part)) next.push(part);
  }
  return next;
}

/** 已选标签里有没有同名的（不分大小写）。 */
export const hasTag = (existing: readonly string[], name: string): boolean =>
  existing.some((tag) => tag.toLowerCase() === name.toLowerCase());

/** 尝试往标签列表里加一个新标签；不合法、重复或已达上限时返回 null。 */
export function addTag(existing: readonly string[], raw: string): string[] | null {
  const name = cleanTagName(raw);
  if (name === "" || hasTag(existing, name) || existing.length >= MAX_TAGS) return null;
  return [...existing, name];
}

/** 按中英文逗号拆成多个标签依次追加；一个都没加上时返回 null。 */
export function addTags(existing: readonly string[], raw: string): string[] | null {
  let next: string[] | null = null;
  for (const part of raw.split(/[,，]/)) {
    const added = addTag(next ?? existing, part);
    if (added) next = added;
  }
  return next;
}

/** 根据当前输入词，从已用标签里挑出最多 8 个未选中的补全项。 */
export function matchingTags(
  used: readonly string[],
  existing: readonly string[],
  draft: string,
): string[] {
  const text = draft.trim().toLowerCase();
  if (text === "") return [];
  return used
    .filter((tag) => !hasTag(existing, tag) && tag.toLowerCase().includes(text))
    .slice(0, 8);
}

/**
 * 按关键词过滤多选候选项（不区分大小写，支持中文子串）。
 * 已选中但不在预设列表里的自定义值一并补进清单，确保用户随时能取消勾选。
 */
export function matchingOptions(
  options: readonly Option[],
  keyword: string,
  selected: readonly string[] = [],
): readonly Option[] {
  const known = new Set(options.map((option) => option.value));
  const custom: Option[] = selected
    .filter((value) => !known.has(value))
    .map((value) => ({ value, label: value }));
  const all = custom.length > 0 ? [...custom, ...options] : options;
  const needle = keyword.trim().toLowerCase();
  return needle === ""
    ? all
    : all.filter((option) => option.label.toLowerCase().includes(needle));
}

/** 多选字段当前输入词能不能作为“自定义新选项”直接添加。 */
export function canAddCustomOption(
  allowCustom: boolean | undefined,
  selected: readonly string[],
  keyword: string,
): boolean {
  const trimmed = keyword.trim();
  return allowCustom === true && trimmed !== "" && !selected.includes(trimmed);
}
