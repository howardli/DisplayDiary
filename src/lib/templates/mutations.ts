import "server-only";
// 模板的改动：新建、修改、删除，连同各自的检查。只能在服务器端使用。
// 行的样子和“哪些模板是这个空间能用的”在 queries.ts，这里从那边拿。
import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { isForeignKeyViolation, isUniqueViolation, nameTaken, visibleOwner } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { categories, editions, templateFields, templates, works } from "../../db/schema.ts";
import { fail } from "../core/result.ts";
import { cleanName } from "../core/text.ts";
import { cleanTagName } from "../tags/normalize.ts";
import { TEMPLATE_NAME_MAX, assignKeys, checkFields } from "./fields.ts";
import type { TemplateInfo } from "./model.ts";
import { templateFieldsSchema } from "./schema.ts";
import { builtInTemplate, isBuiltInTemplate } from "./built-in.ts";
import { findTemplate, rowsOf, toInfo, visibleToSpace } from "./queries.ts";

export type TemplateResult =
  | { ok: true; template: TemplateInfo }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> };

// 名字不能和这个空间能用的任何一个模板重名，自带的也算，不分大小写。
const templateNameTaken = (spaceId: string, name: string, exceptId?: string) =>
  nameTaken(db, templates, {
    scope: visibleToSpace(spaceId),
    id: templates.id,
    name: templates.name,
    value: name,
    exceptId,
  });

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
  const cleaned = base ? existing!.name : cleanName(input.name, TEMPLATE_NAME_MAX);
  if (!base && !cleaned) return fail(`名字要在 1 到 ${TEMPLATE_NAME_MAX} 个字之间`);
  const name = cleaned!;
  if (!base && (await templateNameTaken(spaceId, name, existing?.id))) {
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
    if (isUniqueViolation(error)) return fail("已经有一个叫这个名字的模板了");
    console.error("模板没有保存成功", error);
    return fail("没有保存成功，请稍后再试");
  }
  return { ok: true, template };
}

/** 删除自己建的模板。还有类别或作品在用它时不能删。 */
export async function deleteTemplate(spaceId: string, id: string): Promise<TemplateResult> {
  if (isBuiltInTemplate(id)) return fail("自带的模板不能删除");
  const [row] = await rowsOf(spaceId)
    .where(and(eq(templates.id, id), eq(templates.ownerSpaceId, spaceId)))
    .limit(1);
  if (!row) return fail("这个模板不能删除，它可能是自带的，或者已经不存在了");

  const [usingCategory] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.templateId, id), visibleOwner(categories.ownerSpaceId, spaceId)))
    .limit(1);
  if (usingCategory) return fail(`还有类别在用“${row.name}”这个模板，先把那些类别删掉`);

  const [usingWork] = await db
    .select({ id: works.id })
    .from(works)
    .where(and(eq(works.templateId, id), visibleOwner(works.ownerSpaceId, spaceId)))
    .limit(1);
  if (usingWork) return fail(`还有藏品的作品记录在用“${row.name}”这个模板，暂时不能删`);

  try {
    await db.delete(templates).where(eq(templates.id, id));
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      return fail(`还有类别或藏品在用“${row.name}”这个模板，暂时不能删`);
    }
    console.error("模板没有删除成功", error);
    return fail("没有删除成功，请稍后再试");
  }
  return { ok: true, template: toInfo(row) };
}
