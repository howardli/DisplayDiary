// 模板的增删改查。只能在服务器端使用。
import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { cache } from "react";
import { z } from "zod";
import { db } from "@/db";
import { categories, editions, templateFields, templates, works } from "@/db/schema";
import { cleanTagName } from "@/lib/tags/normalize";
import {
  TEMPLATE_NAME_MAX,
  assignKeys,
  checkFields,
  type OwnField,
} from "./fields";
import { sortTemplates, type TemplateInfo } from "./model";
import { builtInTemplate, isBuiltInTemplate } from "./registry";
import { templateFieldsSchema } from "./schema";

const uniqueViolated = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "23505";

export type TemplateResult =
  | { ok: true; template: TemplateInfo }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> };

const fail = (error: string): TemplateResult => ({ ok: false, error });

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

const toInfo = (row: Row): TemplateInfo => {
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
const visibleToSpace = (spaceId: string) =>
  or(isNull(templates.ownerSpaceId), eq(templates.ownerSpaceId, spaceId));

// 模板连同这个空间在它上面定的那部分。还没定过时右边是空的
const rowsOf = (spaceId: string) =>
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

// 名字去掉首尾空白、把连续的空白合成一个之后，不能是空的，也不能太长。
function cleanName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  return name.length === 0 || name.length > TEMPLATE_NAME_MAX ? null : name;
}

// 名字不能和这个空间能用的任何一个模板重名，自带的也算，不分大小写。
async function nameTaken(spaceId: string, name: string, exceptId?: string): Promise<boolean> {
  const [row] = await db
    .select({ id: templates.id })
    .from(templates)
    .where(
      and(
        visibleToSpace(spaceId),
        sql`lower(${templates.name}) = lower(${name})`,
        exceptId ? sql`${templates.id} <> ${exceptId}` : undefined,
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** 这个空间有没有按这个模板记过版本。改“区分实体和数字”之前要看一眼。 */
async function hasEditions(spaceId: string, templateId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: editions.id })
    .from(editions)
    .innerJoin(works, eq(editions.workId, works.id))
    .where(and(eq(works.templateId, templateId), eq(editions.ownerSpaceId, spaceId)))
    .limit(1);
  return Boolean(row);
}

const saveSchema = templateFieldsSchema.extend({
  // 不带编号是新建
  id: z.string().min(1).max(64).optional(),
  name: z
    .string({ error: "请给模板起个名字" })
    .trim()
    .min(1, { error: "请给模板起个名字" })
    .max(TEMPLATE_NAME_MAX, { error: `名字最多 ${TEMPLATE_NAME_MAX} 个字` }),
});

/**
 * 新建一个模板，或者改一个已有的：名字、自己加的字段、常用标签，一次存好。
 *
 * 自带的模板只能往上加字段，而且只能加在藏品上；名字和形态是定死的。
 * 自己建的模板三层都能加字段。已经有按它记的版本之后，“区分实体和数字”不能再改，
 * 不然已有的版本会对不上。存过的字段，类型和所在的层不能变。
 */
export async function saveTemplate(spaceId: string, raw: unknown): Promise<TemplateResult> {
  const parsed = saveSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "提交的内容不对");
  const input = parsed.data;

  const existing = input.id ? await findTemplate(spaceId, input.id) : null;
  if (input.id && !existing) return fail("这个模板不存在了，请刷新页面");

  const base = existing?.builtIn ? builtInTemplate(existing.id) : undefined;
  const hasFormat = base ? base.hasFormat : input.hasFormat;
  // 自带的模板名字是定死的，不改
  const cleaned = base ? existing!.name : cleanName(input.name);
  if (!base && !cleaned) return fail(`名字要在 1 到 ${TEMPLATE_NAME_MAX} 个字之间`);
  const name = cleaned!;
  if (!base && (await nameTaken(spaceId, name, existing?.id))) {
    return fail("已经有一个叫这个名字的模板了");
  }
  if (existing && !base && existing.hasFormat !== hasFormat && (await hasEditions(spaceId, existing.id))) {
    return fail("已经有按这个模板记的版本了，“区分实体和数字”不能再改");
  }

  const checked = checkFields(
    { ...input, hasFormat },
    { builtIn: base, previous: existing?.fields },
  );
  if (!checked.ok) {
    return { ok: false, error: "有字段没填好，请检查标红的地方", fieldErrors: checked.errors };
  }
  const fields = assignKeys(checked.value, () => randomBytes(4).toString("hex"));
  const suggestedTags = [
    ...new Map(
      input.suggestedTags
        .map((tag) => cleanTagName(tag))
        .filter(Boolean)
        .map((tag) => [tag.toLowerCase(), tag] as const),
    ).values(),
  ];

  const id = existing?.id ?? randomUUID();
  const template: TemplateInfo = {
    id,
    name,
    builtIn: Boolean(base),
    hasFormat,
    fields,
    suggestedTags,
  };
  try {
    await db.transaction(async (tx) => {
      if (!existing) {
        await tx.insert(templates).values({ id, ownerSpaceId: spaceId, name });
      } else if (!base && name !== existing.name) {
        await tx.update(templates).set({ name }).where(eq(templates.id, id));
      }
      await tx
        .insert(templateFields)
        .values({ templateId: id, spaceId, hasFormat, fields, suggestedTags })
        .onConflictDoUpdate({
          target: [templateFields.templateId, templateFields.spaceId],
          set: { hasFormat, fields, suggestedTags },
        });
    });
  } catch (error) {
    // 两个请求同时建了同名的，数据库拦下了后到的这个（23505 是 Postgres 的“违反唯一约束”）
    if (uniqueViolated(error)) return fail("已经有一个叫这个名字的模板了");
    console.error("模板没有保存成功", error);
    return fail("没有保存成功，请稍后再试");
  }
  return { ok: true, template };
}

/** 删除自己建的模板。还有类别在用它时不能删。 */
export async function deleteTemplate(spaceId: string, id: string): Promise<TemplateResult> {
  if (isBuiltInTemplate(id)) return fail("自带的模板不能删除");
  const [row] = await rowsOf(spaceId)
    .where(and(eq(templates.id, id), eq(templates.ownerSpaceId, spaceId)))
    .limit(1);
  if (!row) return fail("这个模板不能删除，它可能是自带的，或者已经不存在了");

  const [using] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.templateId, id),
        or(isNull(categories.ownerSpaceId), eq(categories.ownerSpaceId, spaceId)),
      ),
    )
    .limit(1);
  if (using) return fail(`还有类别在用“${row.name}”这个模板，先把那些类别删掉`);

  await db.delete(templates).where(eq(templates.id, id));
  return { ok: true, template: toInfo(row) };
}
