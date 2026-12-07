"use server";

// 类别的服务器操作：新建、改名、隐藏、挪位置、删除。录入表单里管理类别的那一块调用。只能在服务器端使用。
import { inSpace, refreshAll, EXPIRED } from "../spaces/guard.ts";
import {
  createCategory,
  deleteCategory,
  moveCategory,
  renameCategory,
  setCategoryHidden,
  type CategoryResult,
} from "./mutations.ts";

const expired = (): CategoryResult => ({ ok: false, error: EXPIRED });

/** 新建一个类别。templateId 是它要用的模板的编号，自带的或者自己建的都行。 */
export async function createCategoryAction(
  name: string,
  templateId: string,
): Promise<CategoryResult> {
  return inSpace(async (spaceId) => {
    const result = await createCategory(spaceId, name, templateId);
    if (result.ok) refreshAll();
    return result;
  }, expired());
}

export async function renameCategoryAction(
  categoryId: string,
  name: string,
): Promise<CategoryResult> {
  return inSpace(async (spaceId) => {
    const result = await renameCategory(spaceId, categoryId, name);
    if (result.ok) refreshAll();
    return result;
  }, expired());
}

export async function setCategoryHiddenAction(
  categoryId: string,
  hidden: boolean,
): Promise<CategoryResult> {
  return inSpace(async (spaceId) => {
    const result = await setCategoryHidden(spaceId, categoryId, hidden);
    if (result.ok) refreshAll();
    return result;
  }, expired());
}

/** direction 是 -1 往上、1 往下。 */
export async function moveCategoryAction(categoryId: string, direction: -1 | 1): Promise<void> {
  await inSpace(async (spaceId) => {
    await moveCategory(spaceId, categoryId, direction);
    refreshAll();
  }, undefined);
}

export async function deleteCategoryAction(categoryId: string): Promise<CategoryResult> {
  return inSpace(async (spaceId) => {
    const result = await deleteCategory(spaceId, categoryId);
    if (result.ok) refreshAll();
    return result;
  }, expired());
}
