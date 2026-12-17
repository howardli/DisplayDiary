import "server-only";
// 类别的改动：新建（连它的模板和字段一起建）、改名、藏起来或者放出来、挪位置、删除（模板跟着删），连同各自的检查。
// 只能在服务器端使用。行的样子和“哪些类别是这个空间能用的”在 queries.ts，这里从那边拿。
//
// 一个类别一个模板：模板管录这个类别的东西时要填什么，名字和类别始终一样，跟着类别建、改名、删除。
// 作品是按模板记的，所以模板建好之后不能换。
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  isForeignKeyViolation,
  isUniqueViolation,
  nameTaken,
} from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { categories, categoryPreferences, items } from "../../db/schema.ts";
import { fail, type ActionResult } from "../core/result.ts";
import { cleanName } from "../core/text.ts";
import {
  dropTemplate,
  insertTemplate,
  prepareOwnPart,
  renameTemplate,
  type OwnPartFail,
} from "../templates/mutations.ts";
import type { TemplateInfo } from "../templates/model.ts";
import { templateFieldsSchema } from "../templates/schema.ts";
import { findTemplate } from "../templates/queries.ts";
import { CATEGORY_NAME_MAX, FREE_CATEGORY_ID, type CategoryInfo } from "./model.ts";
import {
  columns,
  findCategory,
  load,
  toInfo,
  visibleToSpace,
} from "./queries.ts";

/**
 * 类别的改动交回来的结果。template 是跟着一起动了的模板：新建出来的、跟着改了名的、跟着删掉的。
 * 没有动模板时（藏起来、挪位置）不带它。
 */
export type CategoryResult = ActionResult<{ category: CategoryInfo; template?: TemplateInfo }>;

/** 新建类别交回来的：建成时类别和它的模板都有；没建成时是一句说明，或者其中哪个字段没填好。 */
export type CategoryFormResult =
  | { ok: true; category: CategoryInfo; template: TemplateInfo }
  | OwnPartFail;

// 名字不能和这个空间能用的任何一个类别重名，内置的也算，不分大小写。
const categoryNameTaken = (spaceId: string, name: string, exceptId?: string) =>
  nameTaken(db, categories, {
    scope: visibleToSpace(spaceId),
    id: categories.id,
    name: categories.name,
    value: name,
    exceptId,
  });

// 新建类别的表单：名字，加上这个类别自己定的那部分（各层的字段这些，结构见 templates/schema.ts）
const newCategorySchema = templateFieldsSchema.extend({
  name: z.string({ error: "请给类别起个名字" }),
});

// 能改名、删除的只有自己建的类别，它们用的模板也是自己建的（内置的类别才用自带的）：名字和存亡都跟着类别走
const templateOf = (spaceId: string, category: CategoryInfo) =>
  category.templateId ? findTemplate(spaceId, category.templateId) : null;

/**
 * 新建一个类别，放在最后，连同它的模板一起建好：要填的字段在同一个表单里定。
 * 新建出来的类别归这个空间所有，可以改名、删除。
 */
export async function createCategory(spaceId: string, raw: unknown): Promise<CategoryFormResult> {
  const parsed = newCategorySchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "提交的内容不对");
  const { name: rawName, ...part } = parsed.data;

  const name = cleanName(rawName, CATEGORY_NAME_MAX);
  if (!name) return fail(`名字要在 1 到 ${CATEGORY_NAME_MAX} 个字之间`);
  if (await categoryNameTaken(spaceId, name)) {
    return fail("已经有一个叫这个名字的类别了");
  }
  const prepared = prepareOwnPart(part);
  if (!prepared.ok) return prepared;

  // 按这个空间当前看到的排序把新类别排到最后，避免受内置行默认值影响
  const existing = (await load(spaceId, true)).filter((row) => row.id !== FREE_CATEGORY_ID);
  const lastOrder = existing.reduce((maxOrder, row) => Math.max(maxOrder, row.sortOrder), -1);

  const id = randomUUID();
  const template: TemplateInfo = { id: randomUUID(), name, ...prepared.value };
  try {
    // 类别和它的模板要么都建成，要么都不建
    await db.transaction(async (tx) => {
      await insertTemplate(tx, spaceId, { id: template.id, name, ...prepared.value });
      await tx.insert(categories).values({
        id,
        ownerSpaceId: spaceId,
        templateId: template.id,
        name,
        sortOrder: lastOrder + 1,
      });
    });
  } catch (error) {
    // 两个请求同时建了同名的，数据库拦下了后到的这个。别的错误照实说，别赖到重名上
    if (isUniqueViolation(error)) return fail("已经有一个叫这个名字的类别了");
    console.error("类别没有保存成功", error);
    return fail("没有保存成功，请稍后再试");
  }
  return {
    ok: true,
    category: { id, name, templateId: template.id, hidden: false, preset: false },
    template,
  };
}

/** 改名。只能改自己建的，内置的不能改。它独占着的模板跟着改名。 */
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

  const before = await findCategory(spaceId, id);
  if (!before) return fail("这个类别不能改名，它可能是内置的，或者已经不存在了");
  // 模板是改名以前读的，待会儿把名字换掉就是现在的了
  const template = await templateOf(spaceId, before);
  try {
    const row = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(categories)
        .set({ name })
        .where(and(eq(categories.id, id), eq(categories.ownerSpaceId, spaceId)))
        .returning(columns);
      if (updated && template) await renameTemplate(tx, template.id, name);
      return updated;
    });
    if (!row) return fail("这个类别不能改名，它可能是内置的，或者已经不存在了");
    return {
      ok: true,
      // 藏没藏起来记在本空间的设置里，update 交回来的行上没有，沿用改名以前读到的
      category: { ...toInfo(row), hidden: before.hidden },
      ...(template ? { template: { ...template, name } } : {}),
    };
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
 * 把一个类别往上或者往下挪一位，挪完之后把本空间的顺序号重新排一遍。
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

/**
 * 删除自己建的类别，它的模板跟着删。里面还有藏品时不能删，先把它们改到别的类别去。
 * 照理不会有作品还按这个模板记着：藏品删掉、换走时，自己记的作品跟着清（见 items/mutations.ts 的 dropOrphanEdition）。
 * 真还有的话数据库不让删模板，这一整个都不删。
 */
export async function deleteCategory(spaceId: string, id: string): Promise<CategoryResult> {
  if (id === FREE_CATEGORY_ID) return fail("自由添加不能删除");
  const before = await findCategory(spaceId, id);
  if (!before) return fail("这个类别不能删除，它可能是内置的，或者已经不存在了");
  const template = await templateOf(spaceId, before);
  try {
    return await db.transaction(async (tx) => {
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
      if (template) await dropTemplate(tx, template.id);
      return { ok: true, category: toInfo(row), ...(template ? { template } : {}) };
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      return fail(`还有东西按“${before.name}”记着，暂时不能删`);
    }
    console.error("类别没有删除成功", error);
    return fail("没有删除成功，请稍后再试");
  }
}
