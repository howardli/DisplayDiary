"use server";

import { revalidatePath } from "next/cache";
import {
  createArea,
  deleteArea,
  moveArea,
  placeItem,
  renameArea,
  setAreaSort,
  type AreaResult,
  type Placement,
} from "@/lib/areas/queries";
import { isAreaSort } from "@/lib/areas/order";
import { getSession } from "@/lib/auth";
import { getDefaultSpaceId } from "@/lib/spaces";

// 盒子的改动会反映在首页、盒子的页面、陈列架和详情页上，所以把整个站点刷新一遍。
const refreshAll = () => revalidatePath("/", "layout");

const expired = (): AreaResult => ({ ok: false, error: "登录状态已过期，请重新登录" });

/** 新建盒子。可以选择把未装盒里某个类别的藏品一次性放进去。 */
export async function createAreaAction(
  name: string,
  fillWithCategory?: string,
): Promise<AreaResult> {
  if (!(await getSession())) return expired();

  const result = await createArea(await getDefaultSpaceId(), name, {
    fillWithCategory,
  });
  if (result.ok) refreshAll();
  return result;
}

export async function renameAreaAction(
  areaId: string,
  name: string,
): Promise<AreaResult> {
  if (!(await getSession())) return expired();

  const result = await renameArea(await getDefaultSpaceId(), areaId, name);
  if (result.ok) refreshAll();
  return result;
}

export async function deleteAreaAction(areaId: string): Promise<void> {
  if (!(await getSession())) return;

  await deleteArea(await getDefaultSpaceId(), areaId);
  refreshAll();
}

/** 把一个盒子挪到首页上的第 index 位（从 0 开始）。上下移一格和拖着放到别处都是它。 */
export async function moveAreaAction(areaId: string, index: number): Promise<void> {
  if (!(await getSession())) return;

  await moveArea(await getDefaultSpaceId(), areaId, index);
  refreshAll();
}

/** 改一个盒子里的藏品按什么排。认不来的值当手动排列。 */
export async function setAreaSortAction(areaId: string, sort: unknown): Promise<AreaResult> {
  if (!(await getSession())) return expired();

  const result = await setAreaSort(
    await getDefaultSpaceId(),
    areaId,
    isAreaSort(sort) ? sort : "manual",
  );
  refreshAll();
  return result;
}

/** 把一件藏品放进某个盒子的第几位，areaId 为 null 是移回未装盒。 */
export async function placeItemAction(itemId: string, placement: Placement): Promise<void> {
  if (!(await getSession())) return;

  await placeItem(await getDefaultSpaceId(), itemId, placement);
  refreshAll();
}
