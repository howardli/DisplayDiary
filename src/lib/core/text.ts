// 整理文字的小工具。不连数据库，服务器、浏览器、脚本都能加载。

/** 把连续的空白（换行、缩进都算）合成一个空格，去掉首尾的空白。页面上的一段文字常常被换行和缩进切开。 */
export const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** 一段文字里的数字，比如页面上的评分、评价人数：空着（或者根本没给）的时候是 null，不是数字时也是 null。 */
export const toNumber = (text: string | null | undefined): number | null => {
  const trimmed = text === undefined || text === null ? "" : squash(text);
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isNaN(value) ? null : value;
};
