// 表单交上来的“类别上自己定的部分”（各层自己加的字段这些）的结构校验。服务器用它把关，浏览器组件不加载这个文件。
// 结构之外的事（字段的名字重不重复、内置的类别只能往藏品上加）在 fields.ts 的 checkFields 里。

import { z } from "zod";
import {
  FIELD_LABEL_MAX,
  OPTION_MAX,
  OPTIONS_MAX,
  OWN_FIELDS_MAX,
  SUGGESTED_TAGS_MAX,
  type OwnFieldInput,
  type TemplateFieldsInput,
} from "./fields.ts";

// 值存在 attributes 里的键：f_ 加 8 位十六进制。只认之前存过的键，见 checkFields
const KEY_PATTERN = /^f_[0-9a-f]{8}$/;

const ownFieldSchema = z.object({
  key: z.string().regex(KEY_PATTERN).optional(),
  layer: z.enum(["work", "edition", "item"]),
  label: z
    .string({ error: "请填写字段的名称" })
    .trim()
    .min(1, { error: "请填写字段的名称" })
    .max(FIELD_LABEL_MAX, { error: `字段的名称最多 ${FIELD_LABEL_MAX} 个字` }),
  kind: z.enum(["text", "number", "date", "select", "multiselect", "boolean"], {
    error: "请选择字段的类型",
  }),
  required: z.boolean(),
  options: z
    .array(
      z
        .string({ error: "候选项要是文字" })
        .trim()
        .min(1, { error: "候选项不能是空的" })
        .max(OPTION_MAX, { error: `候选项最多 ${OPTION_MAX} 个字` }),
    )
    .max(OPTIONS_MAX, { error: `候选项最多 ${OPTIONS_MAX} 个` }),
  format: z.enum(["physical", "digital"]).optional(),
}) satisfies z.ZodType<OwnFieldInput>;

/** 一个类别上，一个空间自己定的那部分。新建类别和改它的字段都交这个形状。 */
export const templateFieldsSchema = z.object({
  hasFormat: z.boolean(),
  fields: z
    .array(ownFieldSchema)
    .max(OWN_FIELDS_MAX, { error: `一个类别最多加 ${OWN_FIELDS_MAX} 个字段` }),
  suggestedTags: z
    .array(
      z
        .string({ error: "常用标签要是文字" })
        .trim()
        .min(1, { error: "常用标签不能是空的" })
        .max(20, { error: "常用标签太长了" }),
    )
    .max(SUGGESTED_TAGS_MAX, { error: `常用标签最多 ${SUGGESTED_TAGS_MAX} 个` }),
}) satisfies z.ZodType<TemplateFieldsInput>;
