// 表单里几种会牵动多处内容的操作：换类别、换形态、选了现成的版本或作品、自己填版本、换到别的版本上、改标题。
// 都是纯函数：拿现在的表单状态，交回操作之后的状态（或者只说哪几项变了）。item-form.tsx 负责把它写进 React 的状态。
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import { FORMAT_KEY, type Format, type TemplateDef } from "@/lib/templates/definition";
import type { FormValues } from "@/components/item-form/fields/values";
import {
  baseOf,
  carriedOf,
  emptyState,
  entryFields,
  toFormValues,
  type EditionBase,
  type FormState,
} from "./form-state";

/**
 * 换类别之后的状态。一个类别一个模板，换了类别字段就全不一样了，作品和版本也留不住：
 * 所以编辑时记着作品和版本的不能换类别（见 lib/categories/model.ts 的 categoryChangeError）。
 */
export function afterCategoryChange(
  previous: FormState,
  id: string,
  next: TemplateDef,
): FormState {
  // 其余的情况字段全都不一样了，只留下名字、照片、两个日期、备注、盒子和标签
  return {
    ...emptyState(id, next),
    id: previous.id,
    // 编辑时换了类别也还是在这件藏品上改
    mode: previous.mode === "edit" ? "edit" : "new",
    title: previous.title,
    photos: previous.photos,
    coverKey: previous.coverKey,
    areaId: previous.areaId,
    tags: previous.tags,
    common: previous.common,
  };
}

/**
 * 换形态（实体 ↔ 数字）：形态记在藏品层，任何时候都能直接换，不影响版本、也不动已经传好的照片。
 * 藏品层里只保留新形态下依然存在的字段（通用字段留着，旧形态专属字段清掉）。
 */
export function formatChanged(previous: FormState, template: TemplateDef, next: Format): FormState {
  const allowed = new Set(entryFields(template, "item", next).map((field) => field.key));
  const kept: FormValues = { [FORMAT_KEY]: next };
  for (const [key, value] of Object.entries(previous.item)) {
    if (allowed.has(key)) kept[key] = value;
  }
  return {
    ...previous,
    item: kept,
  };
}

/** 选用一个现成的版本：作品和版本的信息都从它那里来，照片重新开始，藏品层的形态保持现状。 */
export function editionPicked(edition: EditionLookup): Partial<FormState> {
  return {
    mode: "existing",
    editionId: edition.editionId,
    workId: edition.workId,
    title: edition.workTitle,
    work: toFormValues(edition.workAttributes),
    edition: toFormValues(edition.editionAttributes),
    photos: [],
    coverKey: null,
    editionSource: edition.source,
    workSource: edition.workSource,
    // 选了现成的版本就不是在自己填了
    handEntry: false,
    // 选了现成的版本就不是在照着谁填了
    bases: [],
    baseId: null,
    versionCount: edition.siblings,
    workCoverMediaId: edition.workCoverMediaId,
    workChineseName: edition.workChineseName,
    workAliases: edition.workAliases,
    coverMediaId: edition.coverMediaId,
    existingUse: carriedOf(edition).existingUse ?? null,
  };
}

/**
 * 选中了一个作品：它有好几个版本时先挑是哪一个（pickVersion），只有一个就在它下面新增（underWork）。
 * 联想里只有一个版本的作品点了直接选用版本，不会走到这儿；
 * 万一带进来的作品只有一个版本，就在它下面新增，那一个版本就是能照着填的底子
 */
export function workPicked(work: WorkLookup): Partial<FormState> {
  return {
    mode: work.editionCount > 1 ? "pickVersion" : "underWork",
    workId: work.workId,
    title: work.title,
    edition: {},
    work: toFormValues(work.attributes),
    relations: [],
    photos: [],
    coverKey: null,
    editionSource: null,
    workSource: work.source,
    handEntry: false,
    versionCount: work.editionCount,
    bases: work.editionCount > 1 || !work.onlyEdition ? [] : [baseOf(work.onlyEdition)],
    baseId: null,
    workCoverMediaId: work.coverMediaId,
    workChineseName: work.chineseName,
    workAliases: work.aliases,
    coverMediaId: work.coverMediaId,
    existingUse: null,
  };
}

/**
 * 编辑一件还没挂着作品的东西（自由添加的改成书、唱片、游戏），从联想里选了一个现成的版本：
 * 藏品改挂着它，标题和基本信息跟着它走，还是修改这一件；照片和形态都留着。
 */
export function editionPickedWhileEditing(current: FormState, edition: EditionLookup): FormState {
  return {
    ...current,
    ...editionPicked(edition),
    mode: "edit",
    photos: current.photos,
    coverKey: current.coverKey,
  };
}

/**
 * 编辑一件还没挂着作品的东西，联想里选中的有好几个版本：先进挑版本那一步，挑好了挂上去（见 versionRepointed）。
 * 标题和基本信息先换成这样东西的，照片留着。
 */
export function choosingWhileEditing(current: FormState, work: WorkLookup): FormState {
  return {
    ...current,
    ...workPicked(work),
    mode: "pickVersion",
    photos: current.photos,
    coverKey: current.coverKey,
  };
}

/**
 * 在选中的作品下自己填一个新版本。bases 是这个作品名下已有的版本，可以照着其中一个填：
 * 选了底子，它的资料就先填进来，改哪儿留哪儿（见 baseChosen）。
 */
export function ownVersionStarted(
  current: FormState,
  bases: EditionBase[],
  edition: FormValues = {},
  baseId: string | null = null,
): Partial<FormState> {
  return {
    mode: "underWork",
    editionId: undefined,
    edition,
    editionSource: null,
    existingUse: null,
    coverMediaId: current.workCoverMediaId ?? current.coverMediaId,
    bases,
    baseId,
  };
}

/** 照着哪一个填：底子的资料预填进来。选回“不照着”，版本字段清掉。 */
export function baseChosen(current: FormState, baseId: string): FormState {
  const base = current.bases.find((candidate) => candidate.editionId === baseId);
  if (!base) {
    return {
      ...current,
      baseId: null,
      edition: {},
    };
  }
  return {
    ...current,
    baseId,
    edition: toFormValues(base.attributes),
  };
}

/** “换一个版本”：这个东西有好几个版本时回到挑版本的那一步；只有一个时，就是照着它填一个新的。 */
export function anotherPicked(current: FormState): FormState {
  if (current.versionCount > 1) {
    return {
      ...current,
      ...SWITCHING_VERSION,
      coverMediaId: current.workCoverMediaId ?? current.coverMediaId,
    };
  }
  return {
    ...current,
    ...ownVersionStarted(
      current,
      current.editionId && current.editionSource
        ? [{ editionId: current.editionId, source: current.editionSource, attributes: current.edition }]
        : [],
    ),
  };
}

// 回到挑版本那一步：记不清现在用的是哪个版本
const SWITCHING_VERSION: Partial<FormState> = {
  mode: "pickVersion",
  editionId: undefined,
  edition: {},
  editionSource: null,
  existingUse: null,
  bases: [],
  baseId: null,
};

/** 编辑时的“换成别的版本”：回到挑版本那一步。调用方先把现在的样子记下来，不换了就原样回来。 */
export const switchStarted = (current: FormState): FormState => ({ ...current, ...SWITCHING_VERSION });

/** 编辑时换到了别的版本上：藏品改挂着它。挑的都是同一样东西下的版本，标题、基本信息、形态和照片都不用动。 */
export function versionRepointed(previous: FormState, edition: EditionLookup): FormState {
  return {
    ...previous,
    mode: "edit",
    editionId: edition.editionId,
    edition: toFormValues(edition.editionAttributes),
    editionSource: edition.source,
    coverMediaId: edition.coverMediaId ?? previous.workCoverMediaId ?? previous.coverMediaId,
  };
}

/**
 * 改了标题之后的状态。在已有的东西下填着的时候，原来选中的东西和版本就对不上了，改回“新建”，已经填的内容保留。
 * 编辑时标题是那样东西的名字，改它就是改名（目录里的东西标题框是只读的，只有自己录的能改）
 */
export function titleChanged(current: FormState, title: string): FormState {
  return current.id !== undefined
    ? { ...current, title }
    : {
        ...current,
        title,
        mode: "new",
        editionId: undefined,
        workId: undefined,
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
      };
}

/**
 * 点了联想底下的“新建《标题》”：名字就是它，其余的自己填。另成一个自己录的，目录里有的也一样；
 * 真是同一样东西的话，存完了详情页上会一直提示，点了“并过去”才并（见 src/lib/items/queries/merge.ts）。
 * 自带的模板（书籍、唱片、游戏）一开头只出标题，点了这一行字段才出来（见 form-layout.ts 的 pickFirst)
 */
export function newStarted(current: FormState, title: string): FormState {
  return { ...titleChanged(current, title), handEntry: true };
}
