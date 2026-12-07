// 从外部拿到的字段，导入前按类别字段的规则过一遍。

import { layerSchema, type Attributes } from "../templates/validation.ts";
import type { TemplateDef, Format, Layer } from "../templates/definition.ts";

/**
 * 丢掉不合规的字段，其余的规范化后留下。
 * 一个字段一个字段地校验，这样某个字段有问题时只有它自己被丢掉，整条资料还能导进来。
 */
export function sanitizeAttributes(
  input: Attributes,
  template: TemplateDef,
  layer: Layer,
  format?: Format,
): Attributes {
  const shape = layerSchema(template, layer, format).shape;
  const result: Attributes = {};
  for (const [key, value] of Object.entries(input)) {
    // 这一层里没有定义的键直接丢掉
    const field = shape[key];
    if (!field) continue;
    const parsed = field.safeParse(value);
    if (parsed.success) result[key] = parsed.data;
  }
  return result;
}
