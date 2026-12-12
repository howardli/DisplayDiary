// 盒子的几条规矩和前后端共用的类型。服务器页面、浏览器组件共用，都不查数据库。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上一律叫盒子。
import type { ActionResult } from "../core/result.ts";
import type { ItemCard } from "../items/types.ts";
import type { AreaSort } from "./order.ts";

/** 盒子名字最多这么多个字。新建、改名时的输入框和服务器上的检查都用它。 */
export const AREA_NAME_MAX = 40;

/** 盒子改动的返回值：做成时带着编号，没做成时带着一句给用户看的话。 */
export type AreaResult = ActionResult<{ id: string }>;

/** 藏品要去的地方：放进哪个盒子的第几位（从 0 开始）。每件藏品都要在一个盒子里，没有“移出盒子”这一说。 */
export interface Placement {
  areaId: string;
  index: number;
}

/** 盒子层级路径上的一节：面包屑和藏品详情页上的盒子路径用。 */
export interface BoxCrumb {
  id: string;
  name: string;
}

/**
 * 下拉框和移动目标里的一个盒子，按树形先序排好。
 * path 是从顶层到自己的完整路径（如“游戏 / Switch”）；顶层盒子的 path 就是 name。
 */
export interface BoxOption {
  id: string;
  name: string;
  parentId: string | null;
  path: string;
  depth: number;
}

/** 首页和父盒里的一张盒子格子要的数据：名字、统计和露出来的那几件封面。 */
export interface BoxSummary {
  id: string;
  name: string;
  parentId: string | null;
  sort: AreaSort;
  // 整个子树（自己和所有子盒子）里的藏品总数
  count: number;
  // 直接放在这个盒子里的藏品数（不含子盒子）
  directCount: number;
  // 直接子盒子数量
  childCount: number;
  // 排在最前面的几件（直接藏品不足时按子盒子顺序补足）
  preview: ItemCard[];
}
