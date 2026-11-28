// 类别：录入时可以选的分类。只有标品才有，自己也可以新建。只能在服务器端使用。
import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, isNull, max, ne, or, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { categories, items } from "@/db/schema";
import {
  FREE_CATEGORY_ID,
  sortCategories,
  type CategoryInfo,
} from "@/lib/categories/model";
import { STANDARD_TEMPLATE_IDS, type CategoryId } from "@/lib/categories/registry";

export const CATEGORY_NAME_MAX = 40;

export type CategoryResult =
  | { ok: true; category: CategoryInfo }
  | { ok: false; error: string };

const fail = (error: string): CategoryResult => ({ ok: false, error });

// 表里的一行。交给页面和浏览器组件用的是去掉归属和顺序号的 CategoryInfo
interface Row {
  id: string;
  template: CategoryId;
  name: string;
  // 归哪个空间。内置的是 null，谁都能用，但谁也不能改
  ownerId: string | null;
  sortOrder: number;
  hidden: boolean;
}

const columns = {
  id: categories.id,
  template: categories.template,
  name: categories.name,
  ownerId: categories.ownerSpaceId,
  sortOrder: categories.sortOrder,
  hidden: categories.hidden,
};

// 数据库里 template 是一串文字，取出来时认成字段模板的名字
const toRow = (row: Omit<Row, "template"> & { template: string }): Row => ({
  ...row,
  template: row.template as CategoryId,
});

const toInfo = (row: Row): CategoryInfo => ({
  id: row.id,
  name: row.name,
  template: row.template,
  hidden: row.hidden,
});

// 内置的类别谁都能用；自己建的只有自己的空间能用。
const visibleToSpace = (spaceId: string) =>
  or(isNull(categories.ownerSpaceId), eq(categories.ownerSpaceId, spaceId));

async function load(spaceId: string, includeHidden: boolean): Promise<Row[]> {
  const rows = await db
    .select(columns)
    .from(categories)
    .where(
      includeHidden
        ? visibleToSpace(spaceId)
        : and(visibleToSpace(spaceId), eq(categories.hidden, false)),
    );
  return sortCategories(rows.map(toRow));
}

/** 这个空间能用的类别，标品在前、自由添加在最后。藏起来的不列。同一次请求里只查一次。 */
export const listCategories = cache(async (spaceId: string): Promise<CategoryInfo[]> =>
  (await load(spaceId, false)).map(toInfo),
);

/** 连藏起来的也列出来。编辑藏品的表单用它，才能认出藏品现在所在的类别。 */
export const listAllCategories = cache(async (spaceId: string): Promise<CategoryInfo[]> =>
  (await load(spaceId, true)).map(toInfo),
);

/** 按编号找一个这个空间能用的类别，藏起来的也算。 */
export const findCategory = cache(
  async (spaceId: string, id: string): Promise<CategoryInfo | null> => {
    const [row] = await db
      .select(columns)
      .from(categories)
      .where(and(eq(categories.id, id), visibleToSpace(spaceId)))
      .limit(1);
    return row ? toInfo(toRow(row)) : null;
  },
);

// 名字去掉首尾空白、把连续的空白合成一个之后，不能是空的，也不能太长。
function cleanName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  return name.length === 0 || name.length > CATEGORY_NAME_MAX ? null : name;
}

// 名字不能和这个空间能用的任何一个类别重名，内置的也算，不分大小写。
async function nameTaken(spaceId: string, name: string, exceptId?: string): Promise<boolean> {
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        visibleToSpace(spaceId),
        sql`lower(${categories.name}) = lower(${name})`,
        exceptId ? ne(categories.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * 新建一个类别，放在最后。字段模板只能是标品的：书、唱片、游戏。
 * 新建出来的类别归这个空间所有，可以改名、删除。
 */
export async function createCategory(
  spaceId: string,
  rawName: string,
  template: string,
): Promise<CategoryResult> {
  if (!(STANDARD_TEMPLATE_IDS as readonly string[]).includes(template)) {
    return fail("新建类别时要选一个标品的字段");
  }
  const name = cleanName(rawName);
  if (!name) return fail(`名字要在 1 到 ${CATEGORY_NAME_MAX} 个字之间`);
  if (await nameTaken(spaceId, name)) {
    return fail("已经有一个叫这个名字的类别了");
  }

  const [last] = await db
    .select({ order: max(categories.sortOrder) })
    .from(categories)
    .where(and(visibleToSpace(spaceId), ne(categories.id, FREE_CATEGORY_ID)));

  const id = randomUUID();
  try {
    await db.insert(categories).values({
      id,
      ownerSpaceId: spaceId,
      template,
      name,
      sortOrder: (last?.order ?? -1) + 1,
    });
  } catch {
    // 两个请求同时建了同名的，数据库拦下了后到的这个
    return fail("已经有一个叫这个名字的类别了");
  }
  return { ok: true, category: { id, name, template: template as CategoryId, hidden: false } };
}

/** 改名。只能改自己建的，内置的不能改。 */
export async function renameCategory(
  spaceId: string,
  id: string,
  rawName: string,
): Promise<CategoryResult> {
  const name = cleanName(rawName);
  if (!name) return fail(`名字要在 1 到 ${CATEGORY_NAME_MAX} 个字之间`);
  if (await nameTaken(spaceId, name, id)) {
    return fail("已经有一个叫这个名字的类别了");
  }
  const [row] = await db
    .update(categories)
    .set({ name })
    .where(and(eq(categories.id, id), eq(categories.ownerSpaceId, spaceId)))
    .returning(columns);
  if (!row) return fail("这个类别不能改名，它可能是内置的，或者已经不存在了");
  return { ok: true, category: toInfo(toRow(row)) };
}

/** 把一个类别藏起来或者放出来。藏起来的类别在表单和筛选栏里不出现，里面的藏品不受影响。 */
export async function setCategoryHidden(
  spaceId: string,
  id: string,
  hidden: boolean,
): Promise<CategoryResult> {
  if (id === FREE_CATEGORY_ID) return fail("自由添加不能藏起来");
  const [row] = await db
    .update(categories)
    .set({ hidden })
    .where(and(eq(categories.id, id), visibleToSpace(spaceId)))
    .returning(columns);
  if (!row) return fail("这个类别不存在了，请刷新页面");
  return { ok: true, category: toInfo(toRow(row)) };
}

/**
 * 把一个标品的类别往上或者往下挪一位，挪完之后把顺序号重新排一遍。
 * 藏起来的也在队伍里，这样放出来之后还在原来的位置。
 */
export async function moveCategory(
  spaceId: string,
  id: string,
  direction: -1 | 1,
): Promise<void> {
  const rows = (await load(spaceId, true)).filter((row) => row.id !== FREE_CATEGORY_ID);
  const from = rows.findIndex((row) => row.id === id);
  // 已经在最前或者最后了，不用动
  if (from < 0 || from + direction < 0 || from + direction >= rows.length) return;

  const order = rows.map((row) => row.id);
  [order[from], order[from + direction]] = [order[from + direction], order[from]];
  await db.transaction(async (tx) => {
    for (const [index, categoryId] of order.entries()) {
      await tx.update(categories).set({ sortOrder: index }).where(eq(categories.id, categoryId));
    }
  });
}

/** 删除自己建的类别。里面还有藏品时不能删，先把它们改到别的类别去。 */
export async function deleteCategory(spaceId: string, id: string): Promise<CategoryResult> {
  if (id === FREE_CATEGORY_ID) return fail("自由添加不能删除");
  const [row] = await db
    .select(columns)
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.ownerSpaceId, spaceId)))
    .limit(1);
  if (!row) return fail("这个类别不能删除，它可能是内置的，或者已经不存在了");

  const [using] = await db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.spaceId, spaceId), eq(items.category, id)))
    .limit(1);
  if (using) return fail(`还有藏品在“${row.name}”里，先把它们改到别的类别去`);

  await db.delete(categories).where(eq(categories.id, id));
  return { ok: true, category: toInfo(toRow(row)) };
}
