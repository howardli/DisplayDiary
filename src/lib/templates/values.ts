// 按模板读字段、算显示用的文字：某一层有哪些字段、取值怎么写成文字、卡片和联想里的角标和副标题。
// 都是不查数据库的纯函数，服务器、浏览器、脚本都能加载。模板的结构见 definition.ts，自带的模板见 built-in.ts。
import { FORMAT_FIELD, type FieldDef, type Format, type Layer, type TemplateDef } from "./definition.ts";
export function isFormat(value: unknown): value is Format {
  return value === "physical" || value === "digital";
}

/** 某一层的字段清单。有形态的模板，藏品层第一项固定是形态。 */
export function layerFields(
  template: TemplateDef,
  layer: Layer,
  format?: Format,
): FieldDef[] {
  if (layer === "work") return template.work;
  if (layer === "edition") return template.edition;
  const fields = Array.isArray(template.item)
    ? template.item
    : // 区分形态的模板，没选形态之前先按实体显示。
      (template.item[format ?? "physical"] ?? []);
  return template.hasFormat ? [FORMAT_FIELD, ...fields] : fields;
}

export function findField(
  template: TemplateDef,
  layer: Layer,
  key: string,
  format?: Format,
): FieldDef | undefined {
  return layerFields(template, layer, format).find((field) => field.key === key);
}

/** 单个取值的显示文字：候选项用标签，自定义的照原样显示。 */
export function valueLabel(field: FieldDef, value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  if (field.kind === "boolean") return value ? "是" : "否";
  const text = String(value);
  const unit = field.unit ? ` ${field.unit}` : "";
  return field.options?.find((option) => option.value === text)?.label ?? text + unit;
}

/** 字段取值的显示文字，多选的每个取值算一项，空值不占位。 */
export function valueLabels(field: FieldDef, value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values
    .map((item) => valueLabel(field, item))
    .filter(Boolean);
}

/** 字段取值的显示文字，多选的用“、”连起来。 */
export function fieldValueLabel(field: FieldDef, value: unknown): string {
  return valueLabels(field, value).join("、");
}

/** 从 attributes 里按字段取出所有显示文字，字段不存在时返回空数组。 */
function attrLabels(
  template: TemplateDef,
  layer: Layer,
  attributes: Record<string, unknown> | null | undefined,
  key: string,
  format?: Format,
): string[] {
  const field = findField(template, layer, key, format);
  if (!field || !attributes) return [];
  return valueLabels(field, attributes[key]);
}

/** 从 attributes 里按字段取显示文字，取不到返回空串。 */
export function attrLabel(
  template: TemplateDef,
  layer: Layer,
  attributes: Record<string, unknown> | null | undefined,
  key: string,
  format?: Format,
): string {
  const field = findField(template, layer, key, format);
  if (!field || !attributes) return "";
  return fieldValueLabel(field, attributes[key]);
}

/**
 * 筛选栏里可以用的字段，加上形态。只收有候选项的字段，三层都算：作品的厂商、版本的平台、
 * 自己加在藏品上的单选（自带的模板在藏品层没有字段）。
 * 区分形态的模板，藏品层的字段跟着形态走。
 */
export function filterableFields(
  template: TemplateDef,
  format?: Format,
): { layer: Layer; field: FieldDef }[] {
  const pick = (layer: Layer) =>
    layerFields(template, layer, format)
      .filter((field) => field.filterable && field.options)
      .map((field) => ({ layer, field }));
  return [...pick("work"), ...pick("edition"), ...pick("item")];
}

// ---------- 卡片和联想里怎么显示 ----------

/** 卡片标题下面的小标签：badges 里写的字段在版本层上的取值。 */
export function badgeLabels(
  template: TemplateDef,
  edition: Record<string, unknown> | null | undefined,
): string[] {
  if (!edition) return [];
  return template.badges.flatMap((key) => attrLabels(template, "edition", edition, key));
}

/**
 * 标题下那一行：副标题字段在它所在那一层上的取值，用“ · ”连起来。
 * 副标题记在哪一层由模板说了算：多数模板在版本层，版本层没有字段的模板在作品层。
 */
export function subtitleLabel(
  template: TemplateDef,
  work?: Record<string, unknown> | null,
  edition?: Record<string, unknown> | null,
): string {
  const layer = template.subtitleLayer;
  const attributes = layer === "work" ? work : edition;
  if (!attributes) return "";
  return template.subtitle
    .map((key) => attrLabel(template, layer, attributes, key))
    .filter(Boolean)
    .join(" · ");
}

/**
 * 卡片上的署名：模板点名的作品层字段（作者、艺术家、开发商，见 definition.ts 的 byline）的取值，用“ · ”连起来。
 * 模板没有点名的（自己建的类别没勾“署名”）、或者作品上没有这个取值时是空串，卡片上那一行就不写署名。
 */
export function bylineLabel(
  template: TemplateDef,
  work?: Record<string, unknown> | null,
): string {
  if (!template.byline || !work) return "";
  return template.byline
    .map((key) => attrLabel(template, "work", work, key))
    .filter(Boolean)
    .join(" · ");
}

/**
 * 一个版本的说明：角标的字段在前，副标题在后，字段之间用“ · ”隔开，
 * 同一个字段的几个取值用顿号连着，比如“PS5、Steam · 标准版 · 港中版”。
 */
export function editionSummary(
  template: TemplateDef,
  edition: Record<string, unknown> | null | undefined,
): string {
  if (!edition) return "";
  return [
    ...template.badges.map((key) => attrLabel(template, "edition", edition, key)),
    // 副标题记在作品层的模板，这里取不到，自然就是空的
    ...template.subtitle.map((key) => attrLabel(template, "edition", edition, key)),
  ]
    .filter(Boolean)
    .join(" · ");
}
