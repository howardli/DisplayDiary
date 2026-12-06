// 录入表单内部的数据结构，以及把表单内容变成提交数据的规则。
import { barcodeField } from "@/lib/barcode/codes";
import { FREE_CATEGORY_ID } from "@/lib/categories/model";
import {
  FORMAT_KEY,
  layerFields,
  type FieldDef,
  type Format,
  type Layer,
  type TemplateDef,
  type RelationType,
} from "@/lib/templates/registry";
import type { Attributes } from "@/lib/templates/validation";
import type { ItemPayload } from "@/lib/items/payload";
import type { Source } from "@/lib/items/source";
import { mediaUrl } from "@/lib/media/url";
import type { EditionSuggestion } from "./suggestions";
import type { FieldValue, FormValues } from "@/components/item-form/fields";
import type { PhotoDraft } from "@/components/item-form/photo-uploader";

/** 填了东西的值。“否”也算填了。 */
export const hasValue = (value: FieldValue | undefined) =>
  Array.isArray(value)
    ? value.length > 0
    : typeof value === "boolean"
      ? value
      : value !== undefined && value !== "";

/**
 * 某一层里表单上出的字段：模板里定义了什么就是什么，自己录的和从目录里选中的用的是同一套。
 * 形态是单独选的，不算在里面。
 */
export function entryFields(template: TemplateDef, layer: Layer, format?: Format): FieldDef[] {
  return layerFields(template, layer, format).filter((field) => field.key !== FORMAT_KEY);
}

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

/** 每个模板都有的默认字段里，除去名称的那几个（见 src/lib/templates/registry.ts 的 DEFAULT_FIELDS）。 */
export interface CommonValues {
  // 两个日期都是规范的写法（见 src/lib/partial-date.ts），空着是空串
  acquiredAt: string;
  lostAt: string;
  // 随便写。你手里这一份的价格、新旧、放在哪儿，都写在这儿
  notes: string;
}

/**
 * 自己填版本时能照着填的一个已有版本：它的资料预填进来，改哪儿留哪儿。
 * 照着目录里的版本填，填出来的就是“目录的资料加上自己改的那几处”，比从零开始填齐全。
 */
export interface EditionBase {
  editionId: string;
  source: Source;
  attributes: Attributes;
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
  // 标签的名字
  tags: string[];
  relations: RelationDraft[];
  photos: PhotoDraft[];
  // 哪一张是主图
  coverKey: string | null;
  // 数字版的版本封面
  editionCover: PhotoDraft | null;
  // 选中的版本来自哪里：目录的还是自己填的（见 src/lib/items/source.ts）。还没选中时是 null
  editionSource: Source | null;
  // 选中的东西来自哪里，还没选中时是 null
  workSource: Source | null;
  // 选中的作品一共有几个可以选的版本。“换一个版本”还是“自己填一个新版本”看它
  versionCount: number;
  // 自己填版本时，这样东西名下能照着填的版本；baseId 是现在照着的是哪一个，没照着时是 null
  bases: EditionBase[];
  baseId: string | null;
  // 选中的作品的图：它最早的那个有封面的版本上的封面（作品自己不存封面）。回到“选版本”那一步时显示它
  workCoverMediaId: string | null;
  // 选中的作品的中文名和别名，作品卡上显示在标题下面。只用来显示
  workChineseName: string | null;
  workAliases: string[];
  // 作品卡上的封面，是目录里的封面或者自己传的版本封面
  coverMediaId: string | null;
  // 选中的版本已经有几件藏品在用，最近的那件是哪个。没录过时是 null
  existingUse: { count: number; itemId: string | null } | null;
  // 放进哪个盒子。空字符串表示还没选（只有以前没装盒的旧藏品才会这样）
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
  // 选中的作品和版本来自哪里（见 src/lib/items/source.ts）。编辑时一定给：表单靠它决定哪些资料能改
  workSource?: Source;
  editionSource?: Source;
  // 作品卡上的封面
  coverMediaId?: string | null;
  // 选中的版本已经录过几件，最近的那件是哪个
  existingUse?: { count: number; itemId: string | null };
  // 选中的作品一共有几个可以选的版本
  versionCount?: number;
  // 选中的作品的图，见 FormState 里的 workCoverMediaId
  workCoverMediaId?: string | null;
  // 作品的中文名和别名
  workChineseName?: string | null;
  workAliases?: string[];
  // 挑版本那一步的卡片。页面已经读好时直接给，表单就不用再去取；自己填时它们也就是能照着填的那几个
  editions?: EditionSuggestion[];
  // 现在所在的盒子。以前没装盒的旧藏品不填
  areaId?: string;
  common: Partial<CommonValues>;
}

const EMPTY_COMMON: CommonValues = {
  acquiredAt: "",
  lostAt: "",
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
    tags: [],
    relations: [],
    photos: [],
    coverKey: null,
    editionCover: null,
    editionSource: null,
    workSource: null,
    versionCount: 0,
    bases: [],
    baseId: null,
    workCoverMediaId: null,
    workChineseName: null,
    workAliases: [],
    coverMediaId: null,
    existingUse: null,
    areaId: "",
    common: { ...EMPTY_COMMON },
  };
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

/** 一张已经在库里的版本封面：表单里拿着它的编号，没换的话保存时原样带回去。 */
export const storedCover = (mediaId: string): PhotoDraft => ({
  key: mediaId,
  name: "版本封面",
  mediaId,
  previewUrl: mediaUrl(mediaId, "thumb"),
  status: "done",
});

/** 一个可以选的版本，当作自己填版本时的底子。 */
export const baseOf = ({
  editionId,
  source,
  editionAttributes,
}: EditionSuggestion): EditionBase => ({
  editionId,
  source,
  attributes: editionAttributes,
});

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
    item: toFormValues(initial.item),
    tags: [...initial.tags],
    relations: initial.relations.map((relation) => ({ ...relation })),
    photos,
    coverKey: cover?.mediaId ?? photos[0]?.key ?? null,
    editionCover: initial.editionCoverMediaId ? storedCover(initial.editionCoverMediaId) : null,
    editionSource: initial.editionSource ?? null,
    workSource: initial.workSource ?? null,
    versionCount: initial.versionCount ?? 0,
    // 页面读好的版本清单，自己填时就是能照着填的那几个
    bases: (initial.editions ?? []).map(baseOf),
    baseId: null,
    workCoverMediaId: initial.workCoverMediaId ?? null,
    workChineseName: initial.workChineseName ?? null,
    workAliases: initial.workAliases ?? [],
    coverMediaId: initial.coverMediaId ?? null,
    existingUse: initial.existingUse ?? null,
    areaId: initial.areaId ?? "",
    common: { ...EMPTY_COMMON, ...initial.common },
  };
}

/** 条码记在哪一层：有作品和版本的标品记在版本上（书的 ISBN、唱片的条码），自由添加记在藏品上。 */
export const barcodeLayer = (template: TemplateDef): Layer =>
  template.hasEdition ? "edition" : "item";

/**
 * 换类别时把扫到的条码带到新类别该放的地方：标品记在版本的条码字段上，自由添加记在藏品的“条码”一栏。
 * next 是换好类别之后的表单，这里只管把条码挪过去。
 */
export function carryCode(
  previous: FormState,
  next: FormState,
  from?: TemplateDef,
  to?: TemplateDef,
): FormState {
  const fromField = from && barcodeField(from);
  const current = from && fromField ? previous[barcodeLayer(from)][fromField] : undefined;
  const code = typeof current === "string" ? current.trim() : "";
  const toField = to && barcodeField(to);
  // 没有条码，或者换了类别之后没有地方放它，就原样交回去
  if (!code || !to || !toField) return next;

  const layer = barcodeLayer(to);
  const values = { ...next[layer], [toField]: code };
  return layer === "edition" ? { ...next, edition: values } : { ...next, item: values };
}

// ---------- 提交 ----------

/**
 * 把表单内容整理成提交给服务器的数据。
 * 规则和服务器上的相对应：数字版不收照片，上传的图当成版本的官方封面；
 * 选了现成的版本时带版本的编号，它的资料只有自己填的才跟着交上去；
 * 关联作品只跟作品走，表单里出了关联的编辑器时才带。
 * 日期是从面板上选出来的，写法本来就是规范的（见 src/lib/partial-date.ts），原样交上去。
 */
export function buildPayload(state: FormState, template?: TemplateDef): ItemPayload {
  const digital = state.edition.format === "digital";
  const common = state.common;
  // 关联的编辑器只在新建和编辑时出
  const editsRelations = state.mode === "new" || state.mode === "edit";

  return {
    id: state.mode === "edit" ? state.id : undefined,
    category: state.category,
    tags: state.tags,
    title: state.title.trim(),
    // 选用现成的版本时带它的编号。编辑时也带：和原来的一样就是没换，不一样就是换到了别的版本上
    editionId: state.mode === "existing" || state.mode === "edit" ? state.editionId : undefined,
    // 还在挑版本时也带上作品的编号：这样服务器会当成“在它下面新增版本”去校验，
    // 不会因为没选就新建出一个重复的作品
    workId: state.mode === "underWork" || state.mode === "pickVersion" ? state.workId : undefined,
    work: state.work,
    edition: state.edition,
    item: state.item,
    relations:
      template?.hasEdition && editsRelations
        ? state.relations
            .filter((relation) => relation.toWorkId)
            .map(({ type, toWorkId }) => ({ type, toWorkId }))
        : undefined,
    acquiredAt: common.acquiredAt || undefined,
    lostAt: common.lostAt || undefined,
    notes: common.notes.trim() || undefined,
    // 不传表示还没选盒子（只有以前没装盒的旧藏品会这样，服务器会拦下来）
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
