// 盒子的几条规矩和前后端共用的类型。服务器页面、浏览器组件共用，都不查数据库。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上一律叫盒子。
import type { ActionResult } from "../core/result.ts";

/** 盒子名字最多这么多个字。新建、改名时的输入框和服务器上的检查都用它。 */
export const AREA_NAME_MAX = 40;

/** 盒子改动的返回值：做成时带着编号，没做成时带着一句给用户看的话。 */
export type AreaResult = ActionResult<{ id: string }>;

/** 藏品要去的地方：放进哪个盒子的第几位（从 0 开始）。每件藏品都要在一个盒子里，没有“移出盒子”这一说。 */
export interface Placement {
  areaId: string;
  index: number;
}
