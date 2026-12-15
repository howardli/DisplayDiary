// 模板的数据结构：一套字段，分作品、版本、藏品三层（TemplateDef、FieldDef）。表单、校验、筛选、展示都按它来。
// 自己建的模板全部字段都在数据库里，合成之后和自带的是同一种结构。
// 类别是另一回事：它是录入时选的分类，每个类别挑一个模板来用，见 src/lib/categories/model.ts。
// 这里只有类型和“形态”的几个常量，服务器、浏览器、脚本都能加载。自带的三个模板在 built-in.ts。

export type FieldKind =
  | "text"
  | "number"
  | "date"
  | "select"
  | "multiselect"
  | "boolean";

export interface Option {
  value: string;
  label: string;
}

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  /** 必填 */
  required?: boolean;
  /** 输入框里的占位提示 */
  placeholder?: string;
  /** 数字字段的单位，比如 mm、g */
  unit?: string;
  /** select 和 multiselect 的候选项 */
  options?: readonly Option[];
  /** 除了候选项，还允许自己填写 */
  allowCustom?: boolean;
  /** 是否出现在筛选栏里 */
  filterable?: boolean;
}

export type Format = "physical" | "digital";

export const FORMAT_LABELS: Record<Format, string> = {
  physical: "实体",
  digital: "数字",
};

/** 形态固定存在藏品层 attributes 的这个键里。 */
export const FORMAT_KEY = "format";

export const FORMAT_FIELD: FieldDef = {
  key: FORMAT_KEY,
  label: "形态",
  kind: "select",
  required: true,
  filterable: true,
  options: [
    { value: "physical", label: FORMAT_LABELS.physical },
    { value: "digital", label: FORMAT_LABELS.digital },
  ],
};

/** 字段取值放在哪一层：作品、版本，还是藏品。 */
export type Layer = "work" | "edition" | "item";

/**
 * 一个模板实际用的字段。表单、校验、筛选、展示都只认它。
 * 自带的模板直接就是这里的一份；用户加过字段或者自己建的模板，由 fields.ts 合成出同样的一份。
 */
export interface TemplateDef {
  /** 模板的编号。自带的三个是 book、music、game；自己建的是随机编号 */
  id: string;
  label: string;
  /** 有实体、数字两种形态。区分形态的模板，藏品层第一项固定是形态 */
  hasFormat: boolean;
  /** 有作品层和版本层。只有自由添加（没选类别）没有 */
  hasEdition: boolean;
  work: FieldDef[];
  edition: FieldDef[];
  /** 藏品层字段。区分形态的模板按形态各给一套。 */
  item: FieldDef[] | Partial<Record<Format, FieldDef[]>>;
  /** 在卡片上单独显示成小标签的版本层字段，排在标题下面 */
  badges: string[];
  /** 卡片标题下方显示的字段 */
  subtitle: string[];
  /** 副标题的字段记在哪一层。版本层没有字段的模板（手办这类）用作品层的 */
  subtitleLayer: Exclude<Layer, "item">;
  /**
   * 作品层里说明“谁做的”的字段：书的作者、唱片的艺术家、游戏的开发商。
   * 卡片上排在副标题的前面（见 values.ts 的 bylineLabel）：先看到这是谁的东西，再看是哪一版。
   * 自建的模板没有说哪个字段是署名，不写。
   */
  byline?: readonly string[];
  /**
   * 版本层的这几个字段最能说明“这个人习惯收什么样的”，给一个作品的版本排序时用，靠前的优先。
   * 比如游戏先看平台、再看地区。没写的模板不按习惯排。
   */
  preference?: readonly string[];
  /** 打标签时点一下就能加上的几个 */
  suggestedTags: readonly string[];
  /** 新建类别、挑模板时，每个模板旁边的一句说明 */
  hint: string;
}

/** 版本层有没有要填的东西。都没有时保存会自动建一个默认版本，录入时不出“版本”这一步。 */
export const hasEditionFields = (template: TemplateDef): boolean => template.edition.length > 0;
