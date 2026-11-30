// 录入表单内部的数据结构，以及把表单内容变成提交数据的规则。
import { barcodeField, CODE_ROW_NAME } from "@/lib/barcode/codes";
import { FREE_CATEGORY_ID } from "@/lib/categories/model";
import { parsePartialDate } from "@/lib/partial-date";
import {
  layerFields,
  type FieldDef,
  type RelationType,
  type TemplateDef,
} from "@/lib/templates/registry";
import type { Attributes } from "@/lib/templates/validation";
import type { ItemPayload } from "@/lib/items/payload";
import { mediaUrl } from "@/lib/media/url";
import type { EditionSuggestion } from "./suggestions";
import type { FieldValue, FormValues } from "@/components/item-form/fields";
import type { PhotoDraft } from "@/components/item-form/photo-uploader";

/**
 * 作品和版本从哪里来：
 * - new：新建作品和版本
 * - existing：选用已有版本
 * - pickVersion：选中的作品有不止一个版本，先挑是哪一个
 * - underWork：在已有作品下新增版本
 * - edit：修改已有的藏品
 */
export type FormMode = "new" | "existing" | "pickVersion" | "underWork" | "edit";

/** 从哪个入口进到表单来的。 */
export type FormEntry = "manual" | "photo" | "scan" | "search";

/** 表单顶上的一句提示，比如扫码之后说明了查到了什么、没查到怎么办。 */
export interface FormNotice {
  text: string;
  // 提示后面可以带一个链接
  href?: string;
  linkText?: string;
}

export interface RelationDraft {
  type: RelationType;
  toWorkId: string;
  // 只是用来显示，提交时不带上
  toWorkTitle: string;
}

/** 自己添加的一条“名称 – 值”。 */
export interface CustomRow {
  name: string;
  value: string;
}

export interface CommonValues {
  acquiredAt: string;
  // 按平时书写的金额保存，比如 129.9，提交时再换算成最小货币单位
  price: string;
  currency: string;
  source: string;
  location: string;
  notes: string;
}

export interface FormState {
  id?: string;
  // 类别的编号。自由添加的是 other
  category: string;
  mode: FormMode;
  title: string;
  editionId?: string;
  workId?: string;
  work: FormValues;
  edition: FormValues;
  item: FormValues;
  custom: CustomRow[];
  // 标签的名字
  tags: string[];
  relations: RelationDraft[];
  photos: PhotoDraft[];
  // 哪一张是主图
  coverKey: string | null;
  // 数字版的版本封面
  editionCover: PhotoDraft | null;
  // 选中的已有版本来自公共目录：封面只能看，不能换
  editionShared: boolean;
  // 选中的作品来自公共目录：它的信息只能看，不能改
  workShared: boolean;
  // 选中的作品一共有几个可以选的版本。“换一个版本”还是“自己填一个新版本”看它
  versionCount: number;
  // 选中的作品自己的封面。回到“选版本”那一步时显示它
  workCoverMediaId: string | null;
  // 选中的作品的别名（中文名、简称），作品卡上显示在标题下面。只用来显示
  workAliases: string[];
  // 作品卡上的封面，是目录里的封面或者自己传的版本封面
  coverMediaId: string | null;
  // 选中的版本已经有几件藏品在用，最近的那件是哪个。没录过时是 null
  existingUse: { count: number; itemId: string | null } | null;
  // 放进哪个展示区，空字符串表示还没归类
  areaId: string;
  common: CommonValues;
}

// 页面（服务器组件）交给表单（浏览器组件）的初始数据，都是可以直接序列化的普通值。
export interface FormInitial {
  id?: string;
  category: string;
  mode: FormMode;
  title: string;
  editionId?: string;
  workId?: string;
  work: Attributes;
  edition: Attributes;
  item: Attributes;
  tags: string[];
  relations: RelationDraft[];
  photos: { mediaId: string; isCover: boolean }[];
  editionCoverMediaId?: string;
  // 编辑时：作品和版本来自公共目录，不归这个空间，只能引用不能改
  sharedWork?: boolean;
  sharedEdition?: boolean;
  // 作品卡上的封面
  coverMediaId?: string | null;
  // 选中的版本已经录过几件，最近的那件是哪个
  existingUse?: { count: number; itemId: string | null };
  // 选中的作品一共有几个可以选的版本
  versionCount?: number;
  // 作品自己的封面
  workCoverMediaId?: string | null;
  // 作品的别名（中文名、简称）
  workAliases?: string[];
  // 挑版本那一步的卡片。页面已经读好时直接给，表单就不用再去取
  editions?: EditionSuggestion[];
  // 现在所在的展示区，没归类时不填
  areaId?: string;
  common: Partial<CommonValues>;
}

const EMPTY_COMMON: CommonValues = {
  acquiredAt: "",
  price: "",
  currency: "CNY",
  source: "",
  location: "",
  notes: "",
};

/** 新建一个藏品。没给类别就是自由添加。photoIds 是已经传好的照片，比如在添加页拍的。 */
export function initialForNew(
  category: string = FREE_CATEGORY_ID,
  photoIds: string[] = [],
): FormInitial {
  return {
    category,
    mode: "new",
    title: "",
    work: {},
    edition: {},
    item: {},
    tags: [],
    relations: [],
    photos: photoIds.map((mediaId, index) => ({ mediaId, isCover: index === 0 })),
    common: {},
  };
}

/** template 是这个类别用的模板，换类别后表单从它重新开始。 */
export function emptyState(category: string, template?: TemplateDef): FormState {
  return {
    category,
    mode: "new",
    title: "",
    work: {},
    // 有实体和数字之分的类别，默认先选实体
    edition: template?.hasFormat ? { format: "physical" } : {},
    item: {},
    custom: [],
    tags: [],
    relations: [],
    photos: [],
    coverKey: null,
    editionCover: null,
    editionShared: false,
    workShared: false,
    versionCount: 0,
    workCoverMediaId: null,
    workAliases: [],
    coverMediaId: null,
    existingUse: null,
    areaId: "",
    common: { ...EMPTY_COMMON },
  };
}

// 服务器存的自定义信息理论上都是“名称、内容”的文字，这里还是确认一下。
function readCustomRows(value: unknown): CustomRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    typeof entry === "object" &&
    entry !== null &&
    typeof entry.name === "string" &&
    typeof entry.value === "string"
      ? [{ name: entry.name, value: entry.value }]
      : [],
  );
}

// 服务器存下来的字段取值都是这几种类型，这里确认一遍再交给输入框。
const isFieldValue = (value: unknown): value is FieldValue =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean" ||
  (Array.isArray(value) && value.every((item) => typeof item === "string"));

export function toFormValues(attributes: Attributes): FormValues {
  const values: FormValues = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (isFieldValue(value)) values[key] = value;
  }
  return values;
}

/** 从页面给的初始数据生成表单状态。template 是这个类别用的模板。 */
export function toFormState(initial: FormInitial, template?: TemplateDef): FormState {
  const photos: PhotoDraft[] = initial.photos.map((photo) => ({
    key: photo.mediaId,
    name: "已上传的照片",
    mediaId: photo.mediaId,
    previewUrl: mediaUrl(photo.mediaId, "thumb"),
    status: "done",
  }));
  const cover = initial.photos.find((photo) => photo.isCover);
  // 自定义信息单独放着，不和别的字段混在一起
  const { custom, ...item } = initial.item;

  return {
    id: initial.id,
    category: initial.category,
    mode: initial.mode,
    title: initial.title,
    editionId: initial.editionId,
    workId: initial.workId,
    work: toFormValues(initial.work),
    edition: {
      // 自己填版本时（新建，或者在已有作品下新增）有实体和数字之分的，默认先选实体。
      // 选用现成的版本时不替它选：它没带形态（默认版本就是这样）就空着，由录入的人决定
      ...(template?.hasFormat && (initial.mode === "new" || initial.mode === "underWork")
        ? { format: "physical" }
        : {}),
      ...toFormValues(initial.edition),
    },
    item: toFormValues(item),
    custom: readCustomRows(custom),
    tags: [...initial.tags],
    relations: initial.relations.map((relation) => ({ ...relation })),
    photos,
    coverKey: cover?.mediaId ?? photos[0]?.key ?? null,
    editionCover: initial.editionCoverMediaId
      ? {
          key: initial.editionCoverMediaId,
          name: "版本封面",
          mediaId: initial.editionCoverMediaId,
          previewUrl: mediaUrl(initial.editionCoverMediaId, "thumb"),
          status: "done",
        }
          : null,
    editionShared: Boolean(initial.sharedEdition),
    workShared: Boolean(initial.sharedWork),
    versionCount: initial.versionCount ?? 0,
    workCoverMediaId: initial.workCoverMediaId ?? null,
    workAliases: initial.workAliases ?? [],
    coverMediaId: initial.coverMediaId ?? null,
    existingUse: initial.existingUse ?? null,
    areaId: initial.areaId ?? "",
    common: { ...EMPTY_COMMON, ...initial.common },
  };
}

/** 换类别时把扫到的条码带到新类别该放的地方。
 * 标品有自己的条码字段（书的 ISBN、唱片的条码），自由添加记在“条码”那一行补充信息里。
 * next 是换好类别之后的表单，这里只管把条码挪过去。
 */
export function carryCode(
  previous: FormState,
  next: FormState,
  from?: TemplateDef,
  to?: TemplateDef,
): FormState {
  const row = previous.custom.find((item) => item.name === CODE_ROW_NAME);
  const fromField = barcodeField(from);
  const code =
    row?.value.trim() ||
    (fromField && typeof previous.edition[fromField] === "string"
      ? previous.edition[fromField].trim()
      : "");
  if (!code) return next;

  const rest = previous.custom.filter((item) => item !== row);
  const toField = barcodeField(to);
  return toField
    ? { ...next, edition: { ...next.edition, [toField]: code }, custom: rest }
    : { ...next, custom: [{ name: CODE_ROW_NAME, value: code }, ...rest] };
}

// ---------- 金额 ----------

export const CURRENCIES = [
  { value: "CNY", label: "人民币 ¥", symbol: "¥" },
  { value: "JPY", label: "日元 ¥", symbol: "¥" },
  { value: "USD", label: "美元 $", symbol: "$" },
  { value: "EUR", label: "欧元 €", symbol: "€" },
  { value: "GBP", label: "英镑 £", symbol: "£" },
  { value: "HKD", label: "港币 HK$", symbol: "HK$" },
  { value: "TWD", label: "新台币 NT$", symbol: "NT$" },
];

export const currencySymbol = (currency: string) =>
  CURRENCIES.find((item) => item.value === currency)?.symbol ?? currency;

// 日元没有“分”，最小单位就是元。
const minorDigits = (currency: string) => (currency === "JPY" ? 0 : 2);

/**
 * 把平时书写的金额换算成最小货币单位，比如 129.9 元换成 12990 分。
 * 空着、不是数字、或者是负数时返回 undefined。
 */
export function toMinorUnits(text: string, currency: string): number | undefined {
  if (text.trim() === "") return undefined;
  const value = Number(text.trim());
  if (!Number.isFinite(value) || value < 0) return undefined;
  return Math.round(value * 10 ** minorDigits(currency));
}

/** 反过来，把最小货币单位换成平时书写的金额。 */
export function fromMinorUnits(minor: number, currency: string): string {
  return String(minor / 10 ** minorDigits(currency));
}

// ---------- 提交 ----------

/** 日期统一成规范的写法（2019、2019-10、2019-10-05）。读不出来的照原样交上去，由服务器报错。 */
const normalizeDate = (text: string) => {
  const parsed = parsePartialDate(text);
  return parsed.ok ? (parsed.value ?? "") : text.trim();
};

/** 把某一层里日期字段的写法规范一下，其余的字段原样留着。 */
function normalizeDates(values: FormValues, fields: readonly FieldDef[]): FormValues {
  const dates = new Set(
    fields.filter((field) => field.kind === "date").map((field) => field.key),
  );
  if (dates.size === 0) return values;
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      dates.has(key) && typeof value === "string" ? normalizeDate(value) : value,
    ]),
  );
}

/**
 * 把表单内容整理成提交给服务器的数据。
 * 规则和服务器上的相对应：数字版不收照片，上传的图当成版本的官方封面；
 * 选用已有版本时只带版本的编号；关联作品只跟作品走。
 */
export function buildPayload(state: FormState, template?: TemplateDef): ItemPayload {
  const digital = state.edition.format === "digital";
  const common = state.common;
  const price = toMinorUnits(common.price, common.currency);
  const editsWork = state.mode === "new" || state.mode === "edit";
  // 名称和内容都空着的行不提交
  const custom = state.custom.filter((row) => row.name.trim() !== "" || row.value.trim() !== "");
  const format = digital ? "digital" : "physical";

  return {
    id: state.mode === "edit" ? state.id : undefined,
    category: state.category,
    tags: state.tags,
    title: state.title.trim(),
    editionId: state.mode === "existing" ? state.editionId : undefined,
    // 还在挑版本时也带上作品的编号：这样服务器会当成“在它下面新增版本”去校验，
    // 不会因为没选就新建出一个重复的作品
    workId: state.mode === "underWork" || state.mode === "pickVersion" ? state.workId : undefined,
    work: normalizeDates(state.work, template?.work ?? []),
    edition: normalizeDates(state.edition, template ? layerFields(template, "edition") : []),
    item: custom.length > 0
      ? { ...normalizeDates(state.item, template ? layerFields(template, "item", format) : []), custom }
      : normalizeDates(state.item, template ? layerFields(template, "item", format) : []),
    relations:
      template?.hasEdition && editsWork
        ? state.relations
            .filter((relation) => relation.toWorkId)
            .map(({ type, toWorkId }) => ({ type, toWorkId }))
        : undefined,
    acquiredAt: normalizeDate(common.acquiredAt) || undefined,
    price,
    currency: price === undefined ? undefined : common.currency,
    source: common.source.trim() || undefined,
    // 数字版没有存放位置
    location: digital ? undefined : common.location.trim() || undefined,
    notes: common.notes.trim() || undefined,
    // 不传表示还没归类
    areaId: state.areaId || undefined,
    photos: digital
      ? []
      : state.photos
          .filter((photo) => photo.status === "done" && photo.mediaId)
          .map((photo) => ({
            mediaId: photo.mediaId as string,
            isCover: photo.key === state.coverKey,
          })),
    // 选用已有版本时不传，表示保持它原来的封面
    editionCoverMediaId:
      digital && state.editionCover?.status === "done"
        ? state.editionCover.mediaId
        : undefined,
  };
}
