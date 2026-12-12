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
  // 标签本身不分大小写（见 normalizeTagNames 和库里的 lower(name) 唯一索引），建议去重也按小写对齐
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of [...suggested, ...used]) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(name);
    if (result.length >= limit) break;
  }
  return result;
}
