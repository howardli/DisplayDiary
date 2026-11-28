// 标签的名字怎么规范化。表单、服务器共用，不查数据库。

export const TAG_NAME_MAX = 30;
export const MAX_TAGS = 30;

/** 一个标签的名字：去掉开头的 # 和首尾空白，中间连续的空白合成一个。 */
export function cleanTagName(raw: string): string {
  return raw.replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, TAG_NAME_MAX);
}

/** 一组标签：逐个清洗，空的不算，重复的只留第一个（不分大小写），最多留 max 个。 */
export function normalizeTagNames(names: readonly string[], max = MAX_TAGS): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    const name = cleanTagName(raw);
    const key = name.toLowerCase();
    if (name === "" || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
    if (result.length >= max) break;
  }
  return result;
}
