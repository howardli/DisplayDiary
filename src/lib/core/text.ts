// 整理文字的小工具。不连数据库，服务器、浏览器、脚本都能加载。

/** 把连续的空白（换行、缩进都算）合成一个空格，去掉首尾的空白。页面上的一段文字常常被换行和缩进切开。 */
export const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * 按 LIKE 的模式找一段文字之前先转义：模式里 \、%、_ 各有各的意思，要按原样找它们时得先转义。
 * 搜藏品、找同一样东西都用它（见 items/queries/sql.ts、items/queries/merge.ts）。
 */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/**
 * 一个名字收拾过之后合不合格：去掉首尾空白、把连续的空白合成一个（就是 squash）之后，
 * 不能是空的，也不能超过 max 个字。合格时给出收拾好的名字，不合格时是 null。
 * 盒子、类别、模板的名字都按它来（见 areas/、categories/、templates/ 各自的 mutations.ts）。
 */
export const cleanName = (raw: string, max: number): string | null => {
  const name = squash(raw);
  return name.length === 0 || name.length > max ? null : name;
};

/** 一段文字里的数字，比如页面上的评分、评价人数：空着（或者根本没给）的时候是 null，不是数字时也是 null。 */
export const toNumber = (text: string | null | undefined): number | null => {
  const trimmed = text === undefined || text === null ? "" : squash(text);
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isNaN(value) ? null : value;
};

/** 标准 UUID 形态（8-4-4-4-12 十六进制）。在查 Postgres uuid 列前先拦住非法参数，避免 22P02 报错。 */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: string): boolean => UUID.test(value);
