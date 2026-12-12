"use server";

// 盒子的服务器操作：新建、改名、删除、同级挪位置、跨层移动盒子、改排序（盒子里藏品的，和首页盒子的）、放进藏品。首页和盒子页面上的操作调用。只能在服务器端使用。
import { changeInSpace, inSpace, refreshAll } from "../spaces/guard.ts";
import type { AreaResult, Placement } from "./model.ts";
import { isAreaSort, isBoxSort } from "./order.ts";
import {
  createArea,
  deleteArea,
  moveArea,
  placeItem,
  renameArea,
  reparentArea,
  setAreaSort,
  setBoxSort,
} from "./mutations.ts";

/**
 * 新建盒子。parentId 留空建在首页顶层，传入则是建在那个父盒子里。
 * 顶层新建时可以选择把“未装盒”里某个类别的藏品一次性放进去（那儿只留着以前没装盒的旧藏品）。
 */
export async function createAreaAction(
  name: string,
  options?: { parentId?: string | null; fillWithCategory?: string },
): Promise<AreaResult> {
  return changeInSpace((spaceId) => createArea(spaceId, name, options));
}

export async function renameAreaAction(areaId: string, name: string): Promise<AreaResult> {
  return changeInSpace((spaceId) => renameArea(spaceId, areaId, name));
}

/**
 * 删除盒子。里面有藏品时 moveTo 必须是别的盒子；只有子盒子时 moveTo 也可以是 null（挪回首页顶层）。
 * 目标位置有同名子盒子时会返回错误，什么都不动。
 */
export async function deleteAreaAction(
  areaId: string,
  moveTo?: string | null,
): Promise<AreaResult> {
  return changeInSpace((spaceId) => deleteArea(spaceId, areaId, moveTo));
}

/** 把一个盒子挪到同级（首页，或者同一个父盒子）的第 index 位（从 0 开始）。整理时拖着放到别处用它。 */
export async function moveAreaAction(areaId: string, index: number): Promise<void> {
  await inSpace(async (spaceId) => {
    await moveArea(spaceId, areaId, index);
    refreshAll();
  }, undefined);
}

/** 把一个盒子移到另一个盒子里，或者移回首页顶层（targetParentId 为 null）。 */
export async function reparentAreaAction(
  areaId: string,
  targetParentId: string | null,
): Promise<AreaResult> {
  return changeInSpace((spaceId) => reparentArea(spaceId, areaId, targetParentId));
}

/** 改一个盒子里的藏品按什么排。认不来的值当手动排列。 */
export async function setAreaSortAction(areaId: string, sort: unknown): Promise<AreaResult> {
  return changeInSpace((spaceId) =>
    setAreaSort(spaceId, areaId, isAreaSort(sort) ? sort : "manual"),
  );
}

/** 改首页的盒子按什么排（见 src/lib/areas/order.ts 的 BOX_SORTS）。认不来的值当手动排列。 */
export async function setBoxSortAction(sort: unknown): Promise<AreaResult> {
  return changeInSpace((spaceId) => setBoxSort(spaceId, isBoxSort(sort) ? sort : "manual"));
}

/** 把一件藏品放进某个盒子的第几位。每件藏品都要在一个盒子里，所以总要带着盒子。 */
export async function placeItemAction(itemId: string, placement: Placement): Promise<void> {
  await inSpace(async (spaceId) => {
    await placeItem(spaceId, itemId, placement);
    refreshAll();
  }, undefined);
}
