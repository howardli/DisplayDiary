// 由 registry.ts 里的字段定义生成校验规则。表单和服务器共用同一份规则，
// 目录导入也用它来校验从外部拿到的字段。那个脚本要用 node 直接加载这个文件，所以下面的相对路径带着扩展名。

import { z } from "zod";
import { parsePartialDate } from "../partial-date.ts";
import {
  CUSTOM_KEY,
  layerFields,
  type TemplateDef,
  type FieldDef,
  type Format,
  type Layer,
} from "./registry.ts";

export type Attributes = Record<string, unknown>;

export type ParseResult =
  | { ok: true; value: Attributes }
  | { ok: false; errors: Record<string, string> };

const TEXT_MAX = 500;
const CUSTOM_MAX = 50;

/** 日期写错时，告诉人可以怎么写 */
export const DATE_HINT = "可以写成 2019、2019-10 或者 2019-10-05";

// 空白字符串、null、空数组都当作没填。
const blankToUndefined = (value: unknown) => {
  if (typeof value === "string" && value.trim() === "") return undefined;
  if (value === null) return undefined;
  if (Array.isArray(value) && value.length === 0) return undefined;
  return value;
};

// 表单可能把数字传成字符串。
const textToNumber = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? Number(value) : value;

type ErrorMessage = (invalid: string) => (issue: { input: unknown }) => string;

/**
 * 日期：可以只写到年、年月或年月日，写法宽松，存下来的都是规范的那一种
 * （见 src/lib/partial-date.ts）。模板里的日期字段和入手日期共用这一条规则。
 * error 的约定和别处一样：没填时说“必填”，填错了说 invalid。
 */
export function dateSchema(error: ErrorMessage, invalid: string): z.ZodType<string> {
  return z.preprocess(
    // 年份有的是按数字存的
    (value) => (typeof value === "number" ? String(value) : value),
    z
      .string({ error: error(invalid) })
      .transform((text, ctx) => {
        const parsed = parsePartialDate(text);
        if (parsed.ok && parsed.value !== undefined) return parsed.value;
        ctx.addIssue({ code: "custom", message: error(invalid)({ input: text }) });
        return z.NEVER;
      }),
  );
}

// 有固定候选项、又不允许自填的字段，只接受候选项里的值。
function fixedOptionSchema(field: FieldDef, error: ErrorMessage): z.ZodType | undefined {
  if (!field.options || field.allowCustom) return undefined;
  const values = field.options.map((option) => option.value) as [string, ...string[]];
  return z.enum(values, { error: error(`请从候选项里选择${field.label}`) });
}

function freeTextSchema(field: FieldDef, error: ErrorMessage): z.ZodType {
  const required = `${field.label}是必填的`;
  return z
    .string({ error: error(`请填写${field.label}`) })
    .trim()
    .min(1, { error: required })
    .max(TEXT_MAX, { error: `${field.label}太长了` });
}

function fieldSchema(field: FieldDef): z.ZodType {
  const required = `${field.label}是必填的`;
  // 没填和填错了用不同的提示。
  const error: ErrorMessage = (invalid) => (issue) =>
    issue.input === undefined ? required : invalid;

  let base: z.ZodType;
  switch (field.kind) {
    case "text":
      base = freeTextSchema(field, error);
      break;
    case "number":
      base = z.preprocess(
        textToNumber,
        z.number({ error: error(`${field.label}要是数字`) }),
      );
      break;
    case "date":
      base = dateSchema(error, `${field.label}的日期不对，${DATE_HINT}`);
      break;
    case "boolean":
      base = z.boolean({ error: error(`请选择${field.label}`) });
      break;
    case "select":
      base = fixedOptionSchema(field, error) ?? freeTextSchema(field, error);
      break;
    case "multiselect": {
      const single = fixedOptionSchema(field, error) ?? freeTextSchema(field, error);
      base = z
        .array(single, { error: error(`请选择${field.label}`) })
        .min(1, { error: `${field.label}至少选一项` })
        .max(CUSTOM_MAX, { error: `${field.label}选得太多了` });
      break;
    }
  }

  return z.preprocess(
    blankToUndefined,
    field.required ? base : base.optional(),
  );
}

const customAttributeSchema = z.object({
  name: z
    .string({ error: "请填写名称" })
    .trim()
    .min(1, { error: "请填写名称" })
    .max(50, { error: "名称太长了" }),
  value: z
    .string({ error: "请填写内容" })
    .trim()
    .min(1, { error: "请填写内容" })
    .max(TEXT_MAX, { error: "内容太长了" }),
});

// 名称和内容都空着的行直接丢掉。
function dropEmptyCustom(value: unknown) {
  if (!Array.isArray(value)) return blankToUndefined(value);
  const text = (entry: unknown, key: "name" | "value") =>
    typeof entry === "object" && entry !== null
      ? String((entry as Record<string, unknown>)[key] ?? "").trim()
      : "";
  return value.filter(
    (entry) => text(entry, "name") !== "" || text(entry, "value") !== "",
  );
}

/**
 * 某一层的字段取值规则。这一层里没有定义的键会被丢掉。
 * 藏品层除了模板里的字段，还收一份自己补充的“名称 – 值”，什么藏品都可以加。
 */
export function layerSchema(template: TemplateDef, layer: Layer, format?: Format) {
  const shape: Record<string, z.ZodType> = {};
  for (const field of layerFields(template, layer, format)) {
    shape[field.key] = fieldSchema(field);
  }
  if (layer === "item") {
    shape[CUSTOM_KEY] = z.preprocess(
      dropEmptyCustom,
      z
        .array(customAttributeSchema, { error: "自己补充的信息格式不对" })
        .max(CUSTOM_MAX, { error: `自己补充的信息最多 ${CUSTOM_MAX} 条` })
        .optional(),
    );
  }
  return z.object(shape);
}

/**
 * 校验某一层的字段取值，返回规范化后的取值，或者每个字段的错误信息。
 * 错误的键是字段名，自定义信息的是 custom.序号.name 这样的形式。
 */
export function parseLayer(
  input: unknown,
  template: TemplateDef,
  layer: Layer,
  format?: Format,
): ParseResult {
  const source =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? input
      : {};
  const result = layerSchema(template, layer, format).safeParse(source);
  if (result.success) return { ok: true, value: result.data };

  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.map(String).join(".");
    errors[key] ??= issue.message;
  }
  return { ok: false, errors };
}

/** 把 parseLayer 的错误放进表单的返回结果，键名前面加上所属的层。 */
export function mergeErrors(
  target: Record<string, string>,
  layer: Layer,
  errors: Record<string, string>,
): void {
  for (const [key, message] of Object.entries(errors)) {
    target[`${layer}.${key}`] = message;
  }
}
