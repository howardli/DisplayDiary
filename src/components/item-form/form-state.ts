// 录入表单内部的数据结构，以及把表单内容变成提交数据的规则。
import { CATEGORIES, type CategoryId, type RelationType } from "@/lib/categories/registry";
import type { Attributes } from "@/lib/categories/validation";
import type { ItemPayload } from "@/lib/items/payload";
import { mediaUrl } from "@/lib/media/url";
import type { FieldValue, FormValues } from "@/components/item-form/fields";
import type { PhotoDraft } from "@/components/item-form/photo-uploader";

/**
 * 作品和版本从哪里来：
 * - new：新建作品和版本
 * - existing：选用已有版本
 * - underWork：在已有作品下新增版本
 * - edit：修改已有的藏品
 */
export type FormMode = "new" | "existing" | "underWork" | "edit";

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
  category: CategoryId;
  mode: FormMode;
  title: string;
  editionId?: string;
  workId?: string;
  work: FormValues;
  edition: FormValues;
  item: FormValues;
  custom: CustomRow[];
  relations: RelationDraft[];
  photos: PhotoDraft[];
  // 哪一张是主图
  coverKey: string | null;
  // 数字版的版本封面
  editionCover: PhotoDraft | null;
  // 选中的已有版本来自公共目录：封面只能看，不能换
  editionShared: boolean;
  // 放进哪个展示区，空字符串表示还没归类
  areaId: string;
  common: CommonValues;
}

// 页面（服务器组件）交给表单（浏览器组件）的初始数据，都是可以直接序列化的普通值。
export interface FormInitial {
  id?: string;
  category: CategoryId;
  mode: FormMode;
  title: string;
  editionId?: string;
  workId?: string;
  work: Attributes;
  edition: Attributes;
  item: Attributes;
  relations: RelationDraft[];
  photos: { mediaId: string; isCover: boolean }[];
  editionCoverMediaId?: string;
  // 编辑时：作品和版本来自公共目录，不归这个空间，只能引用不能改
  sharedWork?: boolean;
  sharedEdition?: boolean;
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

export function initialForNew(category: CategoryId): FormInitial {
  return {
    category,
    mode: "new",
    title: "",
    work: {},
    edition: {},
    item: {},
    relations: [],
    photos: [],
    common: {},
  };
}

export function emptyState(category: CategoryId): FormState {
  return {
    category,
    mode: "new",
    title: "",
    work: {},
    // 有实体和数字之分的类别，默认先选实体
    edition: CATEGORIES[category].hasFormat ? { format: "physical" } : {},
    item: {},
    custom: [],
    relations: [],
    photos: [],
    coverKey: null,
    editionCover: null,
    editionShared: false,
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

/** 从页面给的初始数据生成表单状态。 */
export function toFormState(initial: FormInitial): FormState {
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
      ...(CATEGORIES[initial.category].hasFormat && initial.mode === "new"
        ? { format: "physical" }
        : {}),
      ...toFormValues(initial.edition),
    },
    item: toFormValues(item),
    custom: readCustomRows(custom),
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
    areaId: initial.areaId ?? "",
    common: { ...EMPTY_COMMON, ...initial.common },
  };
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

/**
 * 把表单内容整理成提交给服务器的数据。
 * 规则和服务器上的相对应：数字版不收照片，上传的图当成版本的官方封面；
 * 选用已有版本时只带版本的编号；关联作品只跟作品走。
 */
export function buildPayload(state: FormState): ItemPayload {
  const digital = state.edition.format === "digital";
  const common = state.common;
  const price = toMinorUnits(common.price, common.currency);
  const editsWork = state.mode === "new" || state.mode === "edit";
  // 名称和内容都空着的行不提交
  const custom = state.custom.filter((row) => row.name.trim() !== "" || row.value.trim() !== "");

  return {
    id: state.mode === "edit" ? state.id : undefined,
    category: state.category,
    title: state.title.trim(),
    editionId: state.mode === "existing" ? state.editionId : undefined,
    workId: state.mode === "underWork" ? state.workId : undefined,
    work: state.work,
    edition: state.edition,
    item: custom.length > 0 ? { ...state.item, custom } : state.item,
    relations:
      CATEGORIES[state.category].hasEdition && editsWork
        ? state.relations
            .filter((relation) => relation.toWorkId)
            .map(({ type, toWorkId }) => ({ type, toWorkId }))
        : undefined,
    acquiredAt: common.acquiredAt || undefined,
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
