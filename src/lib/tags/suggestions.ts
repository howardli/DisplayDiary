// 打标签时的建议。只是建议，点一下才会加上。

/**
 * 打标签时的建议：模板上写的常用几个（suggested），再加上这个空间里用得最多的（used 已经按用得多排在前面）。
 * 自由添加没有常用的，就只用空间里用得最多的。
 */
export function suggestionsFor(
  suggested: readonly string[],
  used: readonly string[],
  limit = 8,
): string[] {
  return [...new Set([...suggested, ...used])].slice(0, limit);
}
