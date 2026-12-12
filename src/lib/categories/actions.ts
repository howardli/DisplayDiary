"use server";

// 类别的服务器操作：新建、改名、隐藏、挪位置、删除。录入表单里管理类别的那一块调用。只能在服务器端使用。
import type { ActionResult } from "../core/result.ts";
import { changeInSpace } from "../spaces/guard.ts";
import {
  createCategory,
  deleteCategory,
  moveCategory,
  renameCategory,
  setCategoryHidden,
  type CategoryResult,
} from "./mutations.ts";

/** 新建一个类别。templateId 是它要用的模板的编号，自带的或者自己建的都行。 */
export async function createCategoryAction(
  name: string,
  templateId: string,
): Promise<CategoryResult> {
  return changeInSpace((spaceId) => createCategory(spaceId, name, templateId));
}

export async function renameCategoryAction(
  categoryId: string,
  name: string,
): Promise<CategoryResult> {
  return changeInSpace((spaceId) => renameCategory(spaceId, categoryId, name));
}

export async function setCategoryHiddenAction(
  categoryId: string,
  hidden: boolean,
): Promise<CategoryResult> {
  return changeInSpace((spaceId) => setCategoryHidden(spaceId, categoryId, hidden));
}

/** direction 是 -1 往上、1 往下。 */
export async function moveCategoryAction(
  categoryId: string,
  direction: -1 | 1,
): Promise<ActionResult> {
  return changeInSpace((spaceId) => moveCategory(spaceId, categoryId, direction));
}

export async function deleteCategoryAction(categoryId: string): Promise<CategoryResult> {
  return changeInSpace((spaceId) => deleteCategory(spaceId, categoryId));
}
