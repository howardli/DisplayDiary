import { squash } from "../core/text.ts";
import { DEFAULT_FIELDS } from "./built-in.ts";
import {
  FORMAT_FIELD,
  type FieldDef,
  type FieldKind,
  type Format,
  type Layer,
  type TemplateDef,
  hasEditionFields,
} from "./definition.ts";

// 用户在模板上自己加的字段：长什么样、怎么校验，以及怎么和自带的字段合成一个模板实际用的字段。
// 都是不查数据库的纯函数，表单（浏览器）、服务器、测试共用同一套规则，
// 所以这里不引入只能在服务器上用的东西。结构上的校验（zod）另放在 schema.ts。
// 相对路径带着扩展名，是为了和同目录的 definition.ts、built-in.ts 保持一致。

/** 一个自己加的字段存进数据库时的样子。 */
export interface OwnField {
  /** 值存在 attributes 里的键。保存时生成，之后不变：f_ 加 8 位十六进制，不会和自带的字段撞上 */
  key: string;
  layer: Layer;
  label: string;
  kind: FieldKind;
  required: boolean;
  /** 单选和多选的候选项。填的是什么字，存的就是什么字 */
  options: string[];
  /** 区分形态的模板里，这个藏品层的字段只用于哪种形态。不写表示两种形态都用 */
  format?: Format;
}

/** 校验通过、但还没补上键的字段。表单交上来的（OwnFieldInput）也是这个形状：还没存过的没有键 */
export type OwnFieldDraft = Omit<OwnField, "key"> & { key?: string };
export type OwnFieldInput = OwnFieldDraft;

export const FIELD_KIND_LABELS: Record<FieldKind, string> = {
  text: "文本",
  number: "数字",
  date: "日期",
  select: "单选",
  multiselect: "多选",
  boolean: "是否",
};

// 界面上不提“作品”：用户看到的只有版本和藏品，作品那层的字段叫“基本信息”
export const LAYER_LABELS: Record<Layer, string> = {
  work: "基本信息",
  edition: "版本",
  item: "藏品",
};

export const FIELD_LABEL_MAX = 30;
export const OPTION_MAX = 40;
export const OPTIONS_MAX = 50;
export const OWN_FIELDS_MAX = 30;
export const SUGGESTED_TAGS_MAX = 12;

export const isChoice = (field: Pick<OwnField, "kind">): boolean =>
  field.kind === "select" || field.kind === "multiselect";

/** 一个模板上，一个空间自己定的那部分。 */
export interface TemplateFieldsInput {
  hasFormat: boolean;
  fields: OwnFieldInput[];
  suggestedTags: string[];
}

/** 校验字段时要知道的两件事。 */
export interface FieldsContext {
  /** 预制的模板带的那部分定义（见 built-in.ts）：定死的层（closed）不能往上加字段，名字也不能和自带的重样 */
  builtIn?: TemplateDef;
  /** 改动之前存着的字段。存过的字段，类型和所在的层不能再变 */
  previous?: readonly OwnField[];
}

export type FieldsResult =
  | { ok: true; value: OwnFieldDraft[] }
  | { ok: false; errors: Record<string, string> };

// 名字比较时不分大小写；全角的空格之类也先压成一个空格
const sameLabel = (a: string, b: string) => squash(a).toLowerCase() === squash(b).toLowerCase();

/**
 * 字段本身合不合规。结构先由 templateFieldsSchema 把关，这里管结构之外的事：
 * 名字不重复、单选多选有候选项、定死的层不能往上加字段、存过的字段不改类型和层。
 * 通过时给出规范化后的字段；存过的字段带着原来的键，新字段的键由调用方补（见 assignKeys）。
 * 错误的键是“第几个字段.哪一项”，比如 2.label。
 */
export function checkFields(
  input: TemplateFieldsInput,
  { builtIn, previous = [] }: FieldsContext = {},
): FieldsResult {
  const errors: Record<string, string> = {};
  const stored = new Map(previous.map((field) => [field.key, field]));
  const seenKeys = new Set<string>();
  const drafts: OwnFieldDraft[] = [];

  input.fields.forEach((field, index) => {
    const at = (name: string) => `${index}.${name}`;
    // 名字去掉首尾空白再比、再存，提示里也写干净的
    const label = field.label.trim();
    if (label === "") errors[at("label")] ??= "请填写字段的名称";

    // 候选项只对单选和多选有意义
    if (isChoice(field)) {
      if (field.options.length === 0) {
        errors[at("options")] = "单选和多选至少要有一个候选项";
      } else if (new Set(field.options).size !== field.options.length) {
        errors[at("options")] = "候选项有重复的";
      }
    }

    // 形态只对区分形态的模板的藏品层有意义
    const format = input.hasFormat && field.layer === "item" ? field.format : undefined;

    // 名称（表单上也显示为“标题”）、入手日期、失去日期每个模板都有，自己加的字段不能和它们重名，免得录的时候出现两个
    if (
      sameLabel(label, "标题") ||
      DEFAULT_FIELDS.some((own) => sameLabel(own.label, label))
    ) {
      errors[at("label")] ??= `“${label}”是每个类别都有的，不用再加`;
    }
    if (input.hasFormat && field.layer === "item" && sameLabel(label, FORMAT_FIELD.label)) {
      errors[at("label")] ??= `“${label}”已经由“区分实体和数字”自带了，不用再加`;
    }

    // 定死的层（公共目录按它的字段存着资料，见 TemplateDef 的 closed）不能往上加字段
    if (builtIn?.closed?.includes(field.layer)) {
      errors[at("layer")] = "内置的类别连着公共目录，基本信息和版本不能动，只能在藏品上加字段";
    } else if (builtIn) {
      const taken = [
        ...(Array.isArray(builtIn.item) ? [builtIn.item] : Object.values(builtIn.item)),
      ]
        .flat()
        .map((own) => own.label);
      if (taken.some((name) => sameLabel(name, label))) {
        errors[at("label")] = `自带的字段里已经有“${label}”了`;
      }
    }

    // 带着以前存过的键的，是改已有的字段：类型和所在的层不能变。不认识的键不留着
    const before = field.key ? stored.get(field.key) : undefined;
    if (before) {
      if (before.kind !== field.kind) {
        errors[at("kind")] ??= "字段的类型存过之后就不能改了，要换就删了重新加";
      }
      if (before.layer !== field.layer) {
        errors[at("layer")] ??= "字段记在哪一层存过之后就不能改了";
      }
      if (seenKeys.has(before.key)) errors[at("label")] ??= "这个字段重复了";
      seenKeys.add(before.key);
    }

    drafts.push({
      layer: field.layer,
      label,
      kind: field.kind,
      required: field.required,
      key: before?.key,
      options: isChoice(field) ? [...field.options] : [],
      format,
    });
  });

  // 同一层里名字不能重复
  drafts.forEach((field, index) => {
    if (errors[`${index}.label`]) return;
    const first = drafts.findIndex(
      (other) => other.layer === field.layer && sameLabel(other.label, field.label),
    );
    if (first !== index) {
      errors[`${index}.label`] = `${LAYER_LABELS[field.layer]}里已经有一个叫“${field.label}”的字段了`;
    }
  });

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: drafts };
}

/** 给还没有键的字段各生成一个键。random 给出 8 位十六进制，由服务器提供。 */
export function assignKeys(
  drafts: readonly OwnFieldDraft[],
  random: () => string,
): OwnField[] {
  const used = new Set(drafts.map((draft) => draft.key).filter(Boolean));
  return drafts.map((draft) => {
    let key = draft.key;
    while (!key) {
      const next = `f_${random()}`;
      if (!used.has(next)) key = next;
    }
    used.add(key);
    return { ...draft, key };
  });
}

/** 自己加的字段变成和自带字段同一种结构。候选项的值就是它的名字。 */
function ownFieldToDef(field: OwnField): FieldDef {
  const choice = isChoice(field);
  const hasOptions = choice && field.options.length > 0;
  return {
    key: field.key,
    label: field.label,
    kind: field.kind,
    required: field.required || undefined,
    // 候选项删了之后，填过的藏品照旧显示原来的字，所以自己加的单选多选总是允许自己填
    allowCustom: choice || undefined,
    options: hasOptions ? field.options.map((option) => ({ value: option, label: option })) : undefined,
    filterable: hasOptions || undefined,
  };
}

/**
 * 合成一个模板实际用的字段：自带的字段在前，自己加的跟在后面。
 * 卡片角标、标题下那一行、给版本排序的偏好，自己建的部分按字段的位置自动定：
 * 版本层第一个单选或多选当角标，其余的进副标题；版本层一个字段都没有时，副标题用作品层的。
 */
export function composeTemplate({
  id,
  label,
  base,
  hasFormat,
  fields,
  suggestedTags,
}: {
  id: string;
  label: string;
  /** 自带的部分。自己建的模板没有 */
  base?: TemplateDef;
  hasFormat: boolean;
  fields: readonly OwnField[];
  suggestedTags: readonly string[];
}): TemplateDef {
  const inLayer = (layer: Layer, format?: Format) =>
    fields
      .filter((field) => field.layer === layer && (layer !== "item" || !field.format || field.format === format))
      .map(ownFieldToDef);

  let item: TemplateDef["item"];
  if (hasFormat) {
    const builtIn = base && !Array.isArray(base.item) ? base.item : {};
    item = {
      physical: [...(builtIn.physical ?? []), ...inLayer("item", "physical")],
      digital: [...(builtIn.digital ?? []), ...inLayer("item", "digital")],
    };
  } else {
    item = [...(base ? (base.item as FieldDef[]) : []), ...inLayer("item")];
  }

  const onEdition = fields.filter((field) => field.layer === "edition");
  const badge = onEdition.find(isChoice);
  const inSubtitle = (field: OwnField) => field !== badge && field.kind !== "boolean";
  const onWork = fields.filter((field) => field.layer === "work");

  return {
    id,
    label,
    hasFormat,
    hasEdition: true,
    work: [...(base?.work ?? []), ...inLayer("work")],
    edition: [...(base?.edition ?? []), ...inLayer("edition")],
    item,
    badges: [...(base?.badges ?? []), ...(badge ? [badge.key] : [])],
    // 版本层有要填的东西时，副标题只看版本层；空着时每件藏品归到默认版本，副标题看作品层
    subtitleLayer:
      (base && hasEditionFields(base)) || onEdition.length > 0 ? "edition" : "work",
    subtitle:
      (base && hasEditionFields(base)) || onEdition.length > 0
        ? [...(base?.subtitle ?? []), ...onEdition.filter(inSubtitle).map((field) => field.key)]
        : onWork.filter(inSubtitle).map((field) => field.key),
    // 署名只用自带的那一个（书的作者、唱片的艺术家）。自己加在作品层的字段说不准哪个算“谁做的”，不当署名
    ...(base?.byline ? { byline: [...base.byline] } : {}),
    preference: [
      ...(base?.preference ?? []),
      ...onEdition.filter(isChoice).map((field) => field.key),
    ],
    suggestedTags: [...new Set([...(base?.suggestedTags ?? []), ...suggestedTags])],
    // 栏位的形状、定死的层、怎么算“同一样东西”：都只有预制的定义里写了，照抄过来。
    // 自己建的模板没有说，各处按默认的来（见 definition.ts 的 TemplateDef）
    ...(base?.slot !== undefined ? { slot: base.slot } : {}),
    ...(base?.closed ? { closed: [...base.closed] } : {}),
    ...(base?.identity
      ? { identity: { makers: [...base.identity.makers], traits: [...base.identity.traits], numerals: base.identity.numerals } }
      : {}),
  };
}
