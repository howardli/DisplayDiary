// 录入表单内部的数据结构，以及把表单内容变成提交数据的规则。
import { FREE_CATEGORY_ID } from "@/lib/categories/model";
import type { Attributes } from "@/lib/templates/validation";
import type { ItemPayload } from "@/lib/items/payload";
import type { Source } from "@/lib/items/source";
import { mediaUrl } from "@/lib/images/url";
import type { FieldValue, FormValues } from "@/components/item-form/fields/field-input";
import type { EditionLookup } from "@/lib/items/types";
import type { PhotoDraft } from "@/components/item-form/photo/photo-draft";
import {
  FORMAT_KEY,
  type FieldDef,
  type Format,
  type Layer,
  type TemplateDef,
} from "@/lib/templates/definition";
import { layerFields } from "@/lib/templates/values";
import type { RelationType } from "@/lib/templates/built-in";

/**
 * 填了东西的值。“否”也算填了：是否类的字段选了“否”是人填的，没选才是空的（undefined）。
 */
export const hasValue = (value: FieldValue | undefined) =>
  Array.isArray(value) ? value.length > 0 : value !== undefined && value !== "";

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
type FormMode = "new" | "existing" | "pickVersion" | "underWork" | "edit";

/** 表单顶上的一句提示，比如贴的豆瓣链接刚刚收录进了目录。 */
export interface FormNotice {
  text: string;
}

export interface RelationDraft {
  type: RelationType;
  toWorkId: string;
  // 只是用来显示，提交时不带上
  toWorkTitle: string;
}

/** 每个模板都有的默认字段里，除去名称的那几个（见 src/lib/templates/built-in.ts 的 DEFAULT_FIELDS）。 */
interface CommonValues {
  // 两个日期都是规范的写法（见 src/lib/core/partial-date.ts），空着是空串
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
  // 点了联想底下的“新建《标题》”，剩下的自己填。自带的模板（书籍、唱片、游戏）一开头只出标题，点了它字段才出来
  // （见 form-layout.ts 的 pickFirst）
  handEntry: boolean;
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
  editions?: EditionLookup[];
  // 现在所在的盒子。以前没装盒的旧藏品不填
  areaId?: string;
  common: Partial<CommonValues>;
}

const EMPTY_COMMON: CommonValues = {
  acquiredAt: "",
  lostAt: "",
  notes: "",
};

// 已经拍好的照片（在添加页拍的）带进表单，第一张当主图
export const pendingPhotos = (photoIds: readonly string[]): FormInitial["photos"] =>
  photoIds.map((mediaId, index) => ({ mediaId, isCover: index === 0 }));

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
    photos: pendingPhotos(photoIds),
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
    handEntry: false,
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

/** 一张已经在库里的图：表单里拿着它的编号，预览用服务器上的缩略图。 */
const storedPhoto = (mediaId: string, name: string): PhotoDraft => ({
  key: mediaId,
  name,
  mediaId,
  previewUrl: mediaUrl(mediaId, "thumb"),
  status: "done",
});

/** 一张已经在库里的版本封面：表单里拿着它的编号，没换的话保存时原样带回去。 */
export const storedCover = (mediaId: string): PhotoDraft => storedPhoto(mediaId, "版本封面");

/** 一个可以选的版本，当作自己填版本时的底子。 */
export const baseOf = ({
  editionId,
  source,
  editionAttributes,
}: EditionLookup): EditionBase => ({
  editionId,
  source,
  attributes: editionAttributes,
});

/**
 * 选中一个版本时跟着来的两样：它自带的封面（目录里的版本用目录的封面，自己填的数字版用它原来那张），
 * 和它已经有几件藏品在用。带着它进表单（form-initial.ts）和在表单里选中它（form-transitions.ts）用的是这一套。
 */
export function carriedOf(
  edition: EditionLookup,
): Pick<FormInitial, "editionCoverMediaId" | "existingUse"> {
  return {
    editionCoverMediaId:
      edition.source === "catalog" ? (edition.coverMediaId ?? undefined) : (edition.ownCoverMediaId ?? undefined),
    existingUse: edition.itemCount > 0 ? { count: edition.itemCount, itemId: edition.latestItemId } : undefined,
  };
}

/** 从页面给的初始数据生成表单状态。template 是这个类别用的模板。 */
export function toFormState(initial: FormInitial, template?: TemplateDef): FormState {
  const photos = initial.photos.map((photo) => storedPhoto(photo.mediaId, "已上传的照片"));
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
    handEntry: false,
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

// ---------- 提交 ----------

/**
 * 把表单内容整理成提交给服务器的数据。
 * 规则和服务器上的相对应：数字版不收照片，上传的图当成版本的官方封面；
 * 选了现成的版本时带版本的编号，它的资料只有自己填的才跟着交上去；
 * 关联作品只跟作品走，表单里出了关联的编辑器时才带。
 * 日期是从面板上选出来的，写法本来就是规范的（见 src/lib/core/partial-date.ts），原样交上去。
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
