import "server-only";
// 类别的改动：新建、改名、藏起来或者放出来、挪位置、删除，连同各自的检查。只能在服务器端使用。
// 行的样子和“哪些类别是这个空间能用的”在 queries.ts，这里从那边拿。
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { isUniqueViolation, nameTaken } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { categories, categoryPreferences, items } from "../../db/schema.ts";
import { fail, type ActionResult } from "../core/result.ts";
import { cleanName } from "../core/text.ts";
import { findTemplate } from "../templates/queries.ts";
import { CATEGORY_NAME_MAX, FREE_CATEGORY_ID, type CategoryInfo } from "./model.ts";
import { columns, findCategory, load, toInfo, visibleToSpace } from "./queries.ts";

export type CategoryResult = ActionResult<{ category: CategoryInfo }>;

// 名字不能和这个空间能用的任何一个类别重名，内置的也算，不分大小写。
const categoryNameTaken = (spaceId: string, name: string, exceptId?: string) =>
  nameTaken(db, categories, {
    scope: visibleToSpace(spaceId),
    id: categories.id,
    name: categories.name,
    value: name,
    exceptId,
  });

/**
 * 新建一个类别，放在最后。要用哪个模板得说清楚：自带的三个，或者这个空间自己建的。
 * 模板建好之后不能再换，因为作品是按模板记的，换了会对不上。
 * 新建出来的类别归这个空间所有，可以改名、删除。
 */
export async function createCategory(
  spaceId: string,
  rawName: string,
  templateId: string,
): Promise<CategoryResult> {
  const template = await findTemplate(spaceId, templateId);
  if (!template) return fail("新建类别时要选一个模板");

  const name = cleanName(rawName, CATEGORY_NAME_MAX);
  if (!name) return fail(`名字要在 1 到 ${CATEGORY_NAME_MAX} 个字之间`);
  if (await categoryNameTaken(spaceId, name)) {
    return fail("已经有一个叫这个名字的类别了");
  }

  // 按这个空间当前看到的排序把新类别排到最后，避免受内置行默认值影响
  const existing = (await load(spaceId, true)).filter((row) => row.id !== FREE_CATEGORY_ID);
  const lastOrder = existing.reduce((maxOrder, row) => Math.max(maxOrder, row.sortOrder), -1);

  const id = randomUUID();
  try {
    await db.insert(categories).values({
      id,
      ownerSpaceId: spaceId,
      templateId,
      name,
      sortOrder: lastOrder + 1,
    });
  } catch (error) {
    // 两个请求同时建了同名的，数据库拦下了后到的这个。别的错误照实说，别赖到重名上
    if (isUniqueViolation(error)) return fail("已经有一个叫这个名字的类别了");
    console.error("类别没有保存成功", error);
    return fail("没有保存成功，请稍后再试");
  }
  return { ok: true, category: { id, name, templateId, hidden: false } };
}

/** 改名。只能改自己建的，内置的不能改。 */
export async function renameCategory(
  spaceId: string,
  id: string,
  rawName: string,
): Promise<CategoryResult> {
  const name = cleanName(rawName, CATEGORY_NAME_MAX);
  if (!name) return fail(`名字要在 1 到 ${CATEGORY_NAME_MAX} 个字之间`);
  if (await categoryNameTaken(spaceId, name, id)) {
    return fail("已经有一个叫这个名字的类别了");
  }
  try {
    const [row] = await db
      .update(categories)
      .set({ name })
      .where(and(eq(categories.id, id), eq(categories.ownerSpaceId, spaceId)))
      .returning(columns);
    if (!row) return fail("这个类别不能改名，它可能是内置的，或者已经不存在了");
    // 读回带本空间隐藏状态的最新值，免得覆盖掉 category_preferences 里记着的隐藏设置
    const current = await findCategory(spaceId, id);
    return { ok: true, category: current ?? toInfo(row) };
  } catch (error) {
    if (isUniqueViolation(error)) return fail("已经有一个叫这个名字的类别了");
    console.error("类别改名没有保存成功", error);
    return fail("没有保存成功，请稍后再试");
  }
}

/**
 * 把一个类别藏起来或者放出来。藏起来的类别在表单和筛选栏里不出现，里面的藏品不受影响。
 * 只写本空间的 category_preferences，绝不动共享的内置类别行。
 */
export async function setCategoryHidden(
  spaceId: string,
  id: string,
  hidden: boolean,
): Promise<CategoryResult> {
  if (id === FREE_CATEGORY_ID) return fail("自由添加不能藏起来");
  const current = await findCategory(spaceId, id);
  if (!current) return fail("这个类别不存在了，请刷新页面");
  await db
    .insert(categoryPreferences)
    .values({ categoryId: id, spaceId, hidden })
    .onConflictDoUpdate({
      target: [categoryPreferences.categoryId, categoryPreferences.spaceId],
      set: { hidden },
    });
  return { ok: true, category: { ...current, hidden } };
}

/**
 * 把一个选了模板的类别往上或者往下挪一位，挪完之后把本空间的顺序号重新排一遍。
 * 藏起来的也在队伍里，这样放出来之后还在原来的位置。
 * 只写本空间的 category_preferences，绝不动共享的内置类别行。
 */
export async function moveCategory(
  spaceId: string,
  id: string,
  direction: -1 | 1,
): Promise<ActionResult> {
  const rows = (await load(spaceId, true)).filter((row) => row.id !== FREE_CATEGORY_ID);
  const from = rows.findIndex((row) => row.id === id);
  // 已经在最前或者最后了，不用动
  if (from < 0 || from + direction < 0 || from + direction >= rows.length) return { ok: true };

  const order = rows.map((row) => row.id);
  [order[from], order[from + direction]] = [order[from + direction], order[from]];
  await db.transaction(async (tx) => {
    for (const [index, categoryId] of order.entries()) {
      await tx
        .insert(categoryPreferences)
        .values({ categoryId, spaceId, sortOrder: index })
        .onConflictDoUpdate({
          target: [categoryPreferences.categoryId, categoryPreferences.spaceId],
          set: { sortOrder: index },
        });
    }
  });
  return { ok: true };
}

/** 删除自己建的类别。里面还有藏品时不能删，先把它们改到别的类别去。 */
export async function deleteCategory(spaceId: string, id: string): Promise<CategoryResult> {
  if (id === FREE_CATEGORY_ID) return fail("自由添加不能删除");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select(columns)
      .from(categories)
      .where(and(eq(categories.id, id), eq(categories.ownerSpaceId, spaceId)))
      .for("update")
      .limit(1);
    if (!row) return fail("这个类别不能删除，它可能是内置的，或者已经不存在了");

    const [using] = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.spaceId, spaceId), eq(items.category, id)))
      .limit(1);
    if (using) return fail(`还有藏品在“${row.name}”里，先把它们改到别的类别去`);

    await tx.delete(categories).where(eq(categories.id, id));
    return { ok: true, category: toInfo(row) };
  });
}
