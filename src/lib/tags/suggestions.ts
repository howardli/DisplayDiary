// 按字段模板给的几个常用标签。只是建议，点一下才会加上。
import type { CategoryId } from "@/lib/categories/registry";

export const SUGGESTED_TAGS: Partial<Record<CategoryId, readonly string[]>> = {
  book: ["想读", "在读", "已读"],
  music: ["想听", "常听"],
  game: ["想玩", "在玩", "已通关"],
};

/**
 * 打标签时的建议：这个模板常用的几个，再加上这个空间里用得最多的（used 已经按用得多排在前面）。
 * 自由添加没有常用的，就只用空间里用得最多的。
 */
export function suggestionsFor(
  template: CategoryId | undefined,
  used: readonly string[],
  limit = 8,
): string[] {
  const seeded = template ? (SUGGESTED_TAGS[template] ?? []) : [];
  return [...new Set([...seeded, ...used])].slice(0, limit);
}
