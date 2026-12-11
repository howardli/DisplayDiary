"use server";

// 盒子的服务器操作：新建、改名、删除、挪位置、改排序（盒子里藏品的，和首页盒子的）、放进藏品。首页和盒子页面上的操作调用。只能在服务器端使用。
import { EXPIRED } from "../auth/model.ts";
import { changeInSpace, inSpace, refreshAll } from "../spaces/guard.ts";
import { isAreaSort, isBoxSort } from "./order.ts";
import {
  createArea,
  deleteArea,
  moveArea,
  placeItem,
  renameArea,
  setAreaSort,
  setBoxSort,
  type AreaResult,
  type Placement,
} from "./mutations.ts";

const expired = (): AreaResult => ({ ok: false, error: EXPIRED });

/** 新建盒子。可以选择把“未装盒”里某个类别的藏品一次性放进去（那儿只留着以前没装盒的旧藏品）。 */
export async function createAreaAction(
  name: string,
  fillWithCategory?: string,
): Promise<AreaResult> {
  return changeInSpace((spaceId) => createArea(spaceId, name, { fillWithCategory }), expired());
}

export async function renameAreaAction(areaId: string, name: string): Promise<AreaResult> {
  return changeInSpace((spaceId) => renameArea(spaceId, areaId, name), expired());
}

/**
 * 删除盒子。里面有藏品时要带上 moveTo（别的盒子），它们整体挪过去；没带服务器会报错，什么都不动。
 */
export async function deleteAreaAction(areaId: string, moveTo?: string): Promise<void> {
  await inSpace(async (spaceId) => {
    await deleteArea(spaceId, areaId, moveTo);
    refreshAll();
  }, undefined);
}

/** 把一个盒子挪到首页上的第 index 位（从 0 开始）。上下移一格和拖着放到别处都是它。 */
export async function moveAreaAction(areaId: string, index: number): Promise<void> {
  await inSpace(async (spaceId) => {
    await moveArea(spaceId, areaId, index);
    refreshAll();
  }, undefined);
}

/** 改一个盒子里的藏品按什么排。认不来的值当手动排列。 */
export async function setAreaSortAction(areaId: string, sort: unknown): Promise<AreaResult> {
  return changeInSpace(
    (spaceId) => setAreaSort(spaceId, areaId, isAreaSort(sort) ? sort : "manual"),
    expired(),
  );
}

/** 改首页的盒子按什么排（见 src/lib/areas/order.ts 的 BOX_SORTS）。认不来的值当手动排列。 */
export async function setBoxSortAction(sort: unknown): Promise<AreaResult> {
  return changeInSpace(
    (spaceId) => setBoxSort(spaceId, isBoxSort(sort) ? sort : "manual"),
    expired(),
  );
}

/** 把一件藏品放进某个盒子的第几位。每件藏品都要在一个盒子里，所以总要带着盒子。 */
export async function placeItemAction(itemId: string, placement: Placement): Promise<void> {
  await inSpace(async (spaceId) => {
    await placeItem(spaceId, itemId, placement);
    refreshAll();
  }, undefined);
}
