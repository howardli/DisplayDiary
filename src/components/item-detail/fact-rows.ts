// 详情页那张“名称：内容”的表里有哪几行（见 item-facts.tsx）：所在类别的模板各层里填了内容的字段，加上每个模板都有的默认字段。
// 自己的详情页和分享出去的公开页看的是同一张表。纯函数，不依赖 React。
import type { ItemDetail } from "@/lib/items/types";
import { isFormat, layerFields, valueLabels } from "@/lib/templates/values";
import { RELATION_TYPES, defaultFieldLabel } from "@/lib/templates/built-in";
import type { Layer, TemplateDef } from "@/lib/templates/definition";

/** 某一层的字段里填了内容的那些。template 是这件藏品所在类别用的模板。 */
export function layerRows(
  detail: ItemDetail,
  layer: Layer,
  template: TemplateDef,
): [string, string][] {
  const format = isFormat(detail.edition?.attributes.format)
    ? detail.edition.attributes.format
    : undefined;
  const attributes =
    layer === "work"
      ? detail.work?.attributes
      : layer === "edition"
        ? detail.edition?.attributes
        : detail.item.attributes;
  if (!attributes) return [];

  return layerFields(template, layer, format).flatMap((field) => {
    const values = valueLabels(field, attributes[field.key]).filter(Boolean);
    return values.length > 0 ? [[field.label, values.join("、")] as [string, string]] : [];
  });
}

/** 每个模板都有的默认字段：两个日期和备注。 */
export function commonRows({ item }: ItemDetail): [string, string][] {
  const rows: [string, string][] = [];
  if (item.acquiredAt) rows.push([defaultFieldLabel("acquiredAt"), item.acquiredAt]);
  if (item.lostAt) rows.push([defaultFieldLabel("lostAt"), item.lostAt]);
  if (item.notes) rows.push([defaultFieldLabel("notes"), item.notes]);
  return rows;
}

// 关系的文字取决于从哪一边看：在重制版那边，原作是"原作"；在原作那边，它是"重制版"。
export function labelOf(type: string, side: "label" | "inverseLabel") {
  return RELATION_TYPES.find((relation) => relation.value === type)?.[side] ?? "相关";
}
