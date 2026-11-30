// 打标签时的建议。只是建议，点一下才会加上。

import type { TemplateDef } from "@/lib/templates/registry";

/**
 * 打标签时的建议：这个模板常用的几个（写在模板上），再加上这个空间里用得最多的（used 已经按用得多排在前面）。
 * 自由添加没有常用的，就只用空间里用得最多的。
 */
export function suggestionsFor(
  template: TemplateDef | undefined,
  used: readonly string[],
  limit = 8,
): string[] {
  return [...new Set([...(template?.suggestedTags ?? []), ...used])].slice(0, limit);
}
