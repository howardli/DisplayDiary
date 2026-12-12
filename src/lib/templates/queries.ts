import "server-only";
// 模板的查询：这个空间能用的模板，按编号找一个。新建、修改、删除这些改动在 mutations.ts。只能在服务器端使用。
import { and, eq } from "drizzle-orm";
import { cache } from "react";
import { visibleOwner } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { templateFields, templates } from "../../db/schema.ts";
import type { OwnField } from "./fields.ts";
import { sortTemplates, type TemplateInfo } from "./model.ts";
import { builtInTemplate } from "./built-in.ts";

// 表里的一行。交给页面和浏览器组件用的是 TemplateInfo
interface Row {
  id: string;
  name: string;
  // 归哪个空间。自带的为 null，谁都能用，但谁也不能改它的名字或删它
  ownerId: string | null;
  // 这个空间在它上面定的那部分。还没定过时是 null
  hasFormat: boolean | null;
  fields: unknown;
  suggestedTags: unknown;
}

const columns = {
  id: templates.id,
  name: templates.name,
  ownerId: templates.ownerSpaceId,
  hasFormat: templateFields.hasFormat,
  fields: templateFields.fields,
  suggestedTags: templateFields.suggestedTags,
};

export const toInfo = (row: Row): TemplateInfo => {
  const builtIn = row.ownerId === null;
  return {
    id: row.id,
    name: row.name,
    builtIn,
    // 自带的模板区分不区分形态是定死的，不看空间存的那份
    hasFormat: builtIn ? builtInTemplate(row.id)!.hasFormat : (row.hasFormat ?? false),
    fields: (row.fields ?? []) as OwnField[],
    suggestedTags: (row.suggestedTags ?? []) as string[],
  };
};

// 自带的模板谁都能用；自己建的只有自己的空间能用。
export const visibleToSpace = (spaceId: string) =>
  visibleOwner(templates.ownerSpaceId, spaceId);

// 模板连同这个空间在它上面定的那部分。还没定过时右边是空的
export const rowsOf = (spaceId: string) =>
  db
    .select(columns)
    .from(templates)
    .leftJoin(
      templateFields,
      and(eq(templateFields.templateId, templates.id), eq(templateFields.spaceId, spaceId)),
    );

/** 这个空间能用的模板：自带的在前，自己建的按名字排在后面。同一次请求里只查一次。 */
export const listTemplates = cache(async (spaceId: string): Promise<TemplateInfo[]> => {
  const rows = await rowsOf(spaceId).where(visibleToSpace(spaceId));
  return sortTemplates(rows.map(toInfo));
});

/** 按编号找一个这个空间能用的模板。 */
export const findTemplate = cache(
  async (spaceId: string, id: string): Promise<TemplateInfo | null> => {
    const [row] = await rowsOf(spaceId)
      .where(and(eq(templates.id, id), visibleToSpace(spaceId)))
      .limit(1);
    return row ? toInfo(row) : null;
  },
);
