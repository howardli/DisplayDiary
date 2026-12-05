// 盒子的页面地址。

import { buildUrl, type UrlParams } from "@/lib/items/filters";

// 还没放进任何盒子的藏品在首页上也占一格，它也有一个页面。
// 网址上用这个名字：盒子的编号都是 uuid，不会和它撞上。
export const UNASSIGNED_ID = "unassigned";

// 盒子的编号都是这个样子。网址上不是的（除了“未装盒”那个固定的名字）就不用去查了
export const BOX_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 一个盒子的页面地址。id 为 null 是“未装盒”。 */
export function boxHref(id: string | null): string {
  return `/boxes/${id ?? UNASSIGNED_ID}`;
}

// 录入只能在盒子里进行：添加页、扫码页、表单的网址上都带着盒子，一路跳转时也带着。
// 照片、关键词这些别的参数原样接在后面。

/** 盒子里的添加页：搜索、扫码、拍照、手动填写都从这儿进。 */
export function addHref(boxId: string, params?: UrlParams): string {
  return buildUrl("/add", { ...params, box: boxId });
}

/** 盒子里的扫码页。 */
export function scanHref(boxId: string, params?: UrlParams): string {
  return buildUrl("/add/scan", { ...params, box: boxId });
}

/** 在盒子里录一件新藏品。 */
export function newItemsHref(boxId: string, params?: UrlParams): string {
  return buildUrl("/items/new", { ...params, box: boxId });
}
