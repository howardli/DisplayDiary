import "server-only";
// 模板的改动：改自己加的字段、常用标签和“区分实体和数字”。只能在服务器端使用。
// 一个类别一个模板：模板跟着类别建、跟着类别改名和删除，那三处是 categories/mutations.ts 的事，
// 这里给它们留三个小块（insertTemplate、renameTemplate、dropTemplate），往 templates 表里写的只有这个文件。
// 行的样子和“哪些模板是这个空间能用的”在 queries.ts，这里从那边拿。
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/index.ts";
import type { DbExecutor } from "../../db/types.ts";
import { categories, items, templateFields, templates } from "../../db/schema.ts";
import { fail } from "../core/result.ts";
import { cleanTagName } from "../tags/normalize.ts";
import { builtInTemplate } from "./built-in.ts";
import { assignKeys, checkFields, type FieldsContext, type OwnField } from "./fields.ts";
import type { TemplateInfo } from "./model.ts";
import { templateFieldsSchema } from "./schema.ts";
import { findTemplate } from "./queries.ts";

export type TemplateResult =
  | { ok: true; template: TemplateInfo }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> };

/** 一个类别上，这个空间自己定的那部分：区分不区分形态、各层自己加的字段、常用标签、封面栏位的形状。存进 template_fields 的就是它。 */
export interface OwnPart {
  hasFormat: boolean;
  fields: OwnField[];
  suggestedTags: string[];
  /** 封面栏位的宽高比。null 是没挑过，按默认的来 */
  slot: number | null;
}

/** 自己定的那部分没过关：要么整体不对（一句说明），要么是某个字段没填好（交回每个字段自己的错）。 */
export type OwnPartFail = { ok: false; error?: string; fieldErrors?: Record<string, string> };

export type OwnPartResult = { ok: true; value: OwnPart } | OwnPartFail;

// 常用标签按小写去重，留下先填的那个写法
const uniqueTags = (tags: string[]): string[] => [
  ...new Map(
    tags
      .map((tag) => cleanTagName(tag))
      .filter(Boolean)
      .map((tag) => [tag.toLowerCase(), tag] as const),
  ).values(),
];

/**
 * 把表单交上来的“自己定的那部分”查一遍、整理好：结构、字段本身合不合规、给新字段补上键、常用标签去重。
 * 新建类别和改类别的字段两处都用它，规矩只有这一份。context 的意思见 checkFields。
 */
export function prepareOwnPart(raw: unknown, context: FieldsContext = {}): OwnPartResult {
  const parsed = templateFieldsSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "提交的内容不对");
  const checked = checkFields(parsed.data, context);
  if (!checked.ok) {
    return { ok: false, error: "有字段没填好，请检查标红的地方", fieldErrors: checked.errors };
  }
  return {
    ok: true,
    value: {
      hasFormat: parsed.data.hasFormat,
      fields: assignKeys(checked.value, () => randomBytes(4).toString("hex")),
      suggestedTags: uniqueTags(parsed.data.suggestedTags),
      slot: parsed.data.slot ?? null,
    },
  };
}

/** 这个空间有没有按这个模板记过藏品。改“区分实体和数字”之前要看一眼。 */
async function hasItems(spaceId: string, templateId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: items.id })
    .from(items)
    .innerJoin(categories, eq(items.category, categories.id))
    .where(and(eq(categories.templateId, templateId), eq(items.spaceId, spaceId)))
    .limit(1);
  return Boolean(row);
}

const saveSchema = templateFieldsSchema.extend({
  // 只改已有的：模板是跟着类别一起建的，这里不新建
  id: z.string().min(1).max(64),
});

/**
 * 改一个类别的字段：各层自己加的字段、常用标签，自己建的类别还有“区分实体和数字”和封面栏位的形状，一次存好。
 *
 * 内置的类别（书籍、唱片、游戏）的形态是定死的，定死的层不能往上加字段（见 TemplateDef 的 closed）；
 * 别的类别三层都能加字段。已经有按它记的藏品之后，“区分实体和数字”不能再改，不然已有的藏品会对不上。
 * 存过的字段，类型和所在的层不能变。
 */
export async function saveTemplate(spaceId: string, raw: unknown): Promise<TemplateResult> {
  const parsed = saveSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "提交的内容不对");
  const { id, ...part } = parsed.data;

  const existing = await findTemplate(spaceId, id);
  if (!existing) return fail("这个类别不存在了，请刷新页面");
  // 有预制的定义的（见 built-in.ts）：形态和定死的层由它说了算，不看空间存的那份
  const base = builtInTemplate(existing.id);
  const hasFormat = base ? base.hasFormat : part.hasFormat;
  if (!base && existing.hasFormat !== hasFormat && (await hasItems(spaceId, existing.id))) {
    return fail("已经有按这个类别记的藏品了，“区分实体和数字”不能再改");
  }

  // 预制的类别封面栏位的形状是定死的，不看空间存的那份
  const prepared = prepareOwnPart(
    { ...part, hasFormat, slot: base ? null : part.slot },
    { builtIn: base, previous: existing.fields },
  );
  if (!prepared.ok) return prepared;
  const value = prepared.value;

  try {
    await db
      .insert(templateFields)
      .values({ templateId: id, spaceId, ...value })
      .onConflictDoUpdate({
        target: [templateFields.templateId, templateFields.spaceId],
        set: value,
      });
  } catch (error) {
    console.error("类别的字段没有保存成功", error);
    return fail("没有保存成功，请稍后再试");
  }
  return { ok: true, template: { ...existing, ...value } };
}

/**
 * 新建一个自己建的模板，连同这个空间在它上面定的那部分。只在新建类别时用，在调用方的事务里写：
 * 类别和它的模板要么都建成，要么都不建。
 */
export async function insertTemplate(
  tx: DbExecutor,
  spaceId: string,
  template: { id: string; name: string } & OwnPart,
): Promise<void> {
  await tx.insert(templates).values({
    id: template.id,
    ownerSpaceId: spaceId,
    name: template.name,
  });
  await tx.insert(templateFields).values({
    templateId: template.id,
    spaceId,
    hasFormat: template.hasFormat,
    fields: template.fields,
    suggestedTags: template.suggestedTags,
    slot: template.slot,
  });
}

/** 给模板改名。只在类别改名时用：一个类别一个模板，两个名字始终一样。在调用方的事务里写。 */
export async function renameTemplate(
  tx: DbExecutor,
  templateId: string,
  name: string,
): Promise<void> {
  await tx.update(templates).set({ name }).where(eq(templates.id, templateId));
}

/**
 * 删模板。只在类别删除时用，在调用方的事务里写：类别没有藏品了才能删，模板跟着它一起没了。
 * 还有作品按它记着时数据库不让删（works.template_id），调用方接住这句话告诉人。
 */
export async function dropTemplate(tx: DbExecutor, templateId: string): Promise<void> {
  await tx.delete(templates).where(eq(templates.id, templateId));
}
