import "server-only";
// 类别的查询：录入时能选的类别，每个类别用一个模板。新建、改名、删除这些改动在 mutations.ts。只能在服务器端使用。
import { and, eq, sql } from "drizzle-orm";
import { cache } from "react";
import { visibleOwner } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { categories, categoryPreferences } from "../../db/schema.ts";
import { sortCategories, type CategoryInfo } from "./model.ts";

// 表里的一行。交给页面和浏览器组件用的是去掉归属和顺序号的 CategoryInfo
interface Row {
  id: string;
  // 用哪个模板。自由添加没有
  templateId: string | null;
  name: string;
  // 归哪个空间。内置的是 null，谁都能用，但谁也不能直接改共享行
  ownerId: string | null;
  sortOrder: number;
  hidden: boolean;
}

const effectiveSortOrder = sql<number>`coalesce(${categoryPreferences.sortOrder}, ${categories.sortOrder})`;
const effectiveHidden = sql<boolean>`coalesce(${categoryPreferences.hidden}, ${categories.hidden})`;

export const columns = {
  id: categories.id,
  templateId: categories.templateId,
  name: categories.name,
  ownerId: categories.ownerSpaceId,
  sortOrder: categories.sortOrder,
  hidden: categories.hidden,
};

const spaceColumns = {
  id: categories.id,
  templateId: categories.templateId,
  name: categories.name,
  ownerId: categories.ownerSpaceId,
  sortOrder: effectiveSortOrder,
  hidden: effectiveHidden,
};

export const toInfo = (row: Row): CategoryInfo => ({
  id: row.id,
  name: row.name,
  templateId: row.templateId,
  hidden: row.hidden,
  // 不归任何空间的就是预制的（见 model.ts 的 CategoryInfo）
  preset: row.ownerId === null,
});

// 预制的类别谁都能用；自己建的只有自己的空间能用。
export const visibleToSpace = (spaceId: string) =>
  visibleOwner(categories.ownerSpaceId, spaceId);

const joinPreference = (spaceId: string) =>
  and(
    eq(categoryPreferences.categoryId, categories.id),
    eq(categoryPreferences.spaceId, spaceId),
  );

export async function load(spaceId: string, includeHidden: boolean): Promise<Row[]> {
  const rows = await db
    .select(spaceColumns)
    .from(categories)
    .leftJoin(categoryPreferences, joinPreference(spaceId))
    .where(
      includeHidden
        ? visibleToSpace(spaceId)
        : and(visibleToSpace(spaceId), sql`${effectiveHidden} = false`),
    );
  return sortCategories(rows);
}

/** 这个空间能用的类别，选了模板的在前、自由添加在最后。藏起来的不列。同一次请求里只查一次。 */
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
      .select(spaceColumns)
      .from(categories)
      .leftJoin(categoryPreferences, joinPreference(spaceId))
      .where(and(eq(categories.id, id), visibleToSpace(spaceId)))
      .limit(1);
    return row ? toInfo(row) : null;
  },
);
