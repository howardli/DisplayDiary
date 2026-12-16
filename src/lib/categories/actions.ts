"use server";

// 类别的服务器操作：新建（连模板和字段一起）、改名、隐藏、挪位置、删除。录入表单里管理类别的那一块调用。
// 只能在服务器端使用。
import type { ActionResult } from "../core/result.ts";
import { changeInSpace } from "../spaces/guard.ts";
import {
  createCategory,
  deleteCategory,
  moveCategory,
  renameCategory,
  setCategoryHidden,
  type CategoryFormResult,
  type CategoryResult,
} from "./mutations.ts";

/**
 * 新建一个类别，连同它的模板一起：input 是表单交上来的名字、区分不区分形态、各层的字段、常用标签。
 * 一个类别一个模板，所以没有单独的“选一个模板”或者“新建模板”。里面的规矩见 createCategory。
 */
export async function createCategoryAction(input: unknown): Promise<CategoryFormResult> {
  return changeInSpace((spaceId) => createCategory(spaceId, input));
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
