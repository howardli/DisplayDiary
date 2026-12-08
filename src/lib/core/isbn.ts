// ISBN 的认法：一段文字是不是一个 ISBN，收拾成只剩数字和末尾 X 的写法。谁也不依赖，服务器、浏览器、脚本都能加载。
// 从豆瓣条目页上读 ISBN（见 catalog/douban/book.ts）和录入时打进搜索框找书（见 items/queries/lookup.ts）用的是同一个规矩。

/** 外部编号里记书的 ISBN 时用的来源名（见 src/db/schema.ts 的 externalIds）。 */
export const ISBN_SOURCE = "isbn";

/** ISBN 只留下数字和末尾的 X（分隔符、空白都去掉）。位数不对的当作没有：13 位的要以 978、979 开头，或者正好 10 位。 */
export function normalizeIsbn(text: string | null | undefined): string | null {
  const digits = (text ?? "").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (digits.length === 13 && /^97[89]/.test(digits)) return digits;
  if (digits.length === 10) return digits;
  return null;
}
