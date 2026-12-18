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
 * 标题之外，判断“同一样东西”还要比基本信息里的哪几项（见 src/lib/works/same-thing.ts）。
 */
export interface Identity {
  /** 谁做的，比如书的作者、唱片的艺术家：都得是同一个人，写法可以不一样（见 src/lib/works/title-keys.ts 的 samePerson）。有一边没写的不算 */
  makers: readonly string[];
  /** 还要一样的：两边都写了就必须一样，有一边没写的不比 */
  traits: readonly string[];
  /** 标题里的罗马数字和阿拉伯数字算一样，比如 Final Fantasy VII 和 Final Fantasy 7 */
  numerals: boolean;
}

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
   * 作品层里说明“谁做的”的字段：书的作者、唱片的艺术家、游戏的开发商，自己建的是基本信息里勾了“署名”的那个
   * （见 fields.ts 的 composeTemplate）。卡片上排在副标题的前面（见 values.ts 的 bylineLabel）：先看到这是谁的东西，再看是哪一版。
   * 没点名的（自己建的类别没勾署名）不写。
   */
  byline?: readonly string[];
  /**
   * 版本层的这几个字段最能说明“这个人习惯收什么样的”，给一个作品的版本排序时用，靠前的优先。
   * 比如游戏先看平台、再看地区。没写的模板不按习惯排。
   */
  preference?: readonly string[];
  /** 打标签时点一下就能加上的几个 */
  suggestedTags: readonly string[];
  /**
   * 卡片栏位的宽高比（宽 ÷ 高），列表的卡片和详情页没图时的占位都按它（见 src/lib/images/layout.ts 的 slotRatioOf）。
   * 不写的按 3:4。
   */
  slot?: number;
  /**
   * 定死的几层：谁也不能往上加字段，因为公共目录按这几层的字段存着资料，导入脚本也认它们。
   * 不写的三层都能加（见 fields.ts 的 checkFields）。
   */
  closed?: readonly Layer[];
  /**
   * 怎么算“同一样东西”。写了就只比写的这几项；不写的，基本信息里的每一项都得一样，两边都没写的算一样。
   */
  identity?: Identity;
}

/** 版本层有没有要填的东西。都没有时保存会自动建一个默认版本，录入时不出“版本”这一步。 */
export const hasEditionFields = (template: TemplateDef): boolean => template.edition.length > 0;

/**
 * 基本信息或版本上有没有要填的东西。有的，录一件新东西时一开头只出标题：选了录过的、目录里有的，这些跟着带出来；
 * 没有的，选了也带不出什么资料，字段本来也都在，不用先选（见 src/components/item-form/form-layout.ts 的 pickFirst）。
 */
export const hasFacts = (template: TemplateDef): boolean =>
  template.work.length > 0 || template.edition.length > 0;
