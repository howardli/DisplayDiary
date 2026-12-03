// 盒子的页面地址。

// 还没放进任何盒子的藏品在首页上也占一格，它也有一个页面。
// 网址上用这个名字：盒子的编号都是 uuid，不会和它撞上。
export const UNASSIGNED_ID = "unassigned";

/** 一个盒子的页面地址。id 为 null 是“未装盒”。 */
export function boxHref(id: string | null): string {
  return `/boxes/${id ?? UNASSIGNED_ID}`;
}
