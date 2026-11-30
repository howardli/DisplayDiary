"use server";

import { revalidatePath } from "next/cache";
import {
  createCategory,
  deleteCategory,
  moveCategory,
  renameCategory,
  setCategoryHidden,
  type CategoryResult,
} from "@/lib/categories/queries";
import { getSession } from "@/lib/auth";
import { getDefaultSpaceId } from "@/lib/spaces";

// 类别会出现在录入表单和筛选栏里，所以把整个站点刷新一遍。
const refreshAll = () => revalidatePath("/", "layout");

const expired = (): CategoryResult => ({ ok: false, error: "登录状态已过期，请重新登录" });

/** 新建一个类别。templateId 是它要用的模板的编号，自带的或者自己建的都行。 */
export async function createCategoryAction(
  name: string,
  templateId: string,
): Promise<CategoryResult> {
  if (!(await getSession())) return expired();

  const result = await createCategory(await getDefaultSpaceId(), name, templateId);
  if (result.ok) refreshAll();
  return result;
}

export async function renameCategoryAction(
  categoryId: string,
  name: string,
): Promise<CategoryResult> {
  if (!(await getSession())) return expired();

  const result = await renameCategory(await getDefaultSpaceId(), categoryId, name);
  if (result.ok) refreshAll();
  return result;
}

export async function setCategoryHiddenAction(
  categoryId: string,
  hidden: boolean,
): Promise<CategoryResult> {
  if (!(await getSession())) return expired();

  const result = await setCategoryHidden(await getDefaultSpaceId(), categoryId, hidden);
  if (result.ok) refreshAll();
  return result;
}

/** direction 是 -1 往上、1 往下。 */
export async function moveCategoryAction(categoryId: string, direction: -1 | 1): Promise<void> {
  if (!(await getSession())) return;

  await moveCategory(await getDefaultSpaceId(), categoryId, direction);
  refreshAll();
}

export async function deleteCategoryAction(categoryId: string): Promise<CategoryResult> {
  if (!(await getSession())) return expired();

  const result = await deleteCategory(await getDefaultSpaceId(), categoryId);
  if (result.ok) refreshAll();
  return result;
}
