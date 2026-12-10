// 从表单状态、选中的类别和它用的模板，算出表单上出什么：哪几层显示、哪些字段能填、哪些带着值只能看、
// 哪些收在“更多信息”里。纯函数，不碰 React，item-form.tsx 每次渲染时调用。
import { isFreeCategory, type CategoryInfo } from "@/lib/categories/model";
import type { FieldDef, Format, Layer, TemplateDef } from "@/lib/templates/definition";
import { hasEditionFields } from "@/lib/templates/definition";
import { isBuiltInTemplate, defaultFieldLabel } from "@/lib/templates/built-in";
import { isFormat } from "@/lib/templates/values";
import { entryFields, hasValue, type FormState } from "./form-state";

export type FieldsByLayer = Record<Layer, FieldDef[]>;

const LAYERS: readonly Layer[] = ["work", "edition", "item"];

export interface FormLayout {
  // 自由添加：没有选类别
  free: boolean;
  // 自带的模板（书籍、唱片、游戏）一开头只出标题（带联想）：这些东西大都在公共目录里，先从目录里找，搜到点一下选上，
  // 资料跟着带出来。目录里没有的、或者不想从目录里选的，点联想底下的“新建”自己填，字段那时才出来（见 form-state.ts 的 handEntry）。
  // 新建的还没选也没点“新建”，编辑时自由添加的（和以前没挂版本的）刚改成这三类也是：这时基本信息、版本、形态都不出，也还不能保存
  pickFirst: boolean;
  // 版本层没有任何要填的东西时，保存会自动建一个默认版本，表单里不出“版本”这一步
  editionStep: boolean;
  format: Format | undefined;
  digital: boolean;
  // 编辑的是已有的一件：表单带着它的编号。换成别的版本的那一步（pickVersion）也还是编辑
  editing: boolean;
  // 作品已经定下来了（选好了版本、正在挑版本，或者在它下面新增版本）
  identified: boolean;
  // 正在挑是哪个版本：挑好之前，下面的部分先不显示
  choosing: boolean;
  // 能不能改只看归属，不看是从哪儿进到表单的（见 src/lib/items/source.ts）
  workLocked: boolean;
  editionLocked: boolean;
  // 形态：选中的目录版本只能看。它没带形态时（条目页上没写介质的唱片就是这样）还能选：
  // 选了就是照着它填一个自己的版本，只改形态（见 form-transitions.ts 的 formatChosen）。
  // 编辑时挂着的是目录里没带形态的版本，这一项干脆不出（见 layoutOf 的 formatHidden）
  formatLocked: boolean;
  showWork: boolean;
  showEdition: boolean;
  // 关联作品的编辑器出不出来。关联是作品自己的资料，表单里出了它的编辑器时才改得了：新建作品时，或者编辑自己录的作品时。
  // 录入时选中自己录的东西，基本信息的字段能改，关联不动：表单里没有它的清单（见 form-state.ts 的 buildPayload）
  editsRelations: boolean;
  // 开始自己填版本、而有能照着填的版本时，“照着哪一个填”的选项在“更多信息”里（见 details-section.tsx）。
  // 版本层没有要填的东西的模板（手办这类）不出“版本”这一组，也就没有照着填这一说
  withBases: boolean;
  // 表单上出的字段：模板里有什么就是什么，自己录的和选中的用的是同一套。形态是单独选的，不在其中
  shown: FieldsByLayer;
  // 选中作品或版本时带出来的字段：只出有值的，空着的不占地方
  locked: FieldsByLayer;
  // 能填的字段
  editable: FieldsByLayer;
  // 能填的字段里，明面上的是各层必填的，其余的收进“更多信息”。哪一层不填，哪一层就两头都没有
  required: FieldsByLayer;
  optional: FieldsByLayer;
  // 形态摆在哪儿：明面上还有别的要填时跟着摆在明面上；像自带的模板这样，必填的只有名字，
  // 它就收进“更多信息”（挑版本的时候两头都不出），默认实体，想记成数字版的去那里点一下
  formatOnSurface: boolean;
  formatInDetails: boolean;
  // “更多信息”里的字段：能填的选填项，加上选中作品和版本时带出来的
  inDetails: FieldsByLayer;
}

/**
 * 能填的（editable）和带着值只能看的（locked）用同一套字段，只是一个是输入框，一个是带底色的文字。
 * 新建时东西还没定，当然能填；编辑时也是，改的是自己录的那一部分，还没记东西和版本的旧藏品改成标品时新填的也算。
 * 只有自带的模板（书籍、唱片、游戏）在还没选中、也没点“新建”时什么都不出（见 pickFirst）。
 */
export function layoutOf(
  form: FormState,
  template: TemplateDef,
  selected: CategoryInfo | undefined,
): FormLayout {
  const free = !selected || isFreeCategory(selected);
  const editionStep = hasEditionFields(template);
  const format = isFormat(form.edition.format) ? form.edition.format : undefined;
  const digital = format === "digital";
  const editing = form.id !== undefined;
  const identified =
    form.mode === "existing" || form.mode === "pickVersion" || form.mode === "underWork";
  const choosing = form.mode === "pickVersion";
  // 藏品还没挂在作品上，也没点“新建”自己填（见 form-transitions.ts 的 newStarted）
  const pickFirst =
    isBuiltInTemplate(template.id) && !identified && form.workId === undefined && !form.handEntry;
  const workLocked = editing
    ? form.workSource === "catalog"
    : form.mode !== "new" && form.workSource !== "own";
  const editionLocked = (form.mode === "existing" || editing) && form.editionSource === "catalog";
  const formatLocked =
    (form.mode === "existing" || editing) ? editionLocked && Boolean(format) : false;
  // 编辑时挂着的是目录里没带形态的版本：编辑页上不能新填版本（见 work-block.tsx 的 VersionChoice），形态选了也存不进去，
  // 所以这一项不出。录入时能选，选了就是照着它填一个自己的版本
  const formatHidden = editing && form.editionSource === "catalog" && !format;
  // 基本信息和版本都没有可填的：正在挑版本，或者自带的模板还没选中、也没点“新建”
  const bare = choosing || pickFirst;
  const showWork = template.hasEdition && !bare;
  const showEdition = template.hasEdition && editionStep && !bare;
  const editsRelations = showWork && !workLocked && (form.mode === "new" || editing);
  const withBases = editionStep && form.mode === "underWork" && form.bases.length > 0;

  const shown: FieldsByLayer = {
    work: showWork ? entryFields(template, "work") : [],
    edition: showEdition ? entryFields(template, "edition", format) : [],
    // 藏品层只有自己加的字段，没从目录里选中也能先填
    item: choosing ? [] : entryFields(template, "item", format),
  };
  const brought = (layer: Layer, fields: FieldDef[]) =>
    fields.filter((field) => hasValue(form[layer][field.key]));
  const locked: FieldsByLayer = {
    work: workLocked ? brought("work", shown.work) : [],
    edition: editionLocked ? brought("edition", shown.edition) : [],
    item: [],
  };
  const editable: FieldsByLayer = {
    work: workLocked ? [] : shown.work,
    edition: editionLocked ? [] : shown.edition,
    item: shown.item,
  };
  const pick = (keep: (field: FieldDef) => boolean): FieldsByLayer => ({
    work: editable.work.filter(keep),
    edition: editable.edition.filter(keep),
    item: editable.item.filter(keep),
  });
  const required = pick((field) => field.required === true);
  const optional = pick((field) => !field.required);
  const formatOnSurface = !formatHidden && LAYERS.some((layer) => required[layer].length > 0);
  const formatInDetails = template.hasFormat && !bare && !formatOnSurface && !formatHidden;
  const inDetails: FieldsByLayer = {
    work: [...locked.work, ...optional.work],
    edition: [...locked.edition, ...optional.edition],
    item: optional.item,
  };

  return {
    free,
    pickFirst,
    editionStep,
    format,
    digital,
    editing,
    identified,
    choosing,
    workLocked,
    editionLocked,
    formatLocked,
    showWork,
    showEdition,
    editsRelations,
    withBases,
    shown,
    locked,
    editable,
    required,
    optional,
    formatOnSurface,
    formatInDetails,
    inDetails,
  };
}

/**
 * “更多信息”里人自己填了几项：选填的字段里填了的、关联、标签。
 * fields 给 layout.optional，不给 inDetails：从目录里带出来的不算，那是目录的资料，不是人填的，
 * 所以选了目录里的东西时它不会自己摊开（见 use-item-form.ts）。盒子也不算：新录的藏品总是带着进来的那个盒子。
 */
export function filledDetails(form: FormState, fields: FieldsByLayer): number {
  let count = form.relations.length;
  for (const layer of LAYERS) {
    for (const field of fields[layer]) if (hasValue(form[layer][field.key])) count += 1;
  }
  if (form.tags.length > 0) count += 1;
  return count;
}

/** 收在“更多信息”里的日期填了几个。入口上写“已填几项”时算上它；要不要一开始就摊开不看它。 */
export function filledDates(form: FormState): number {
  return Number(form.common.acquiredAt !== "") + Number(form.common.lostAt !== "");
}

/**
 * “更多信息”收着的时候，入口上那一行小字：里面能填的都有什么。头上是收在里面的日期，后面是 detailLabels 排好的那些。
 * fields 给 layout.optional，不给 inDetails：从目录里带出来的只能看、不用填，写在入口上像是又要人填一遍。
 */
export function detailSummary(fields: FieldsByLayer, editing: boolean, withRelations: boolean, withFormat: boolean): string[] {
  return [
    defaultFieldLabel("acquiredAt"),
    ...(editing ? [defaultFieldLabel("lostAt")] : []),
    ...detailLabels(fields, withRelations, withFormat),
  ];
}

/**
 * “更多信息”折着的时候，入口上用一行小字说说里面都有什么。
 * withRelations：关联作品的编辑器也在里面。withFormat：形态也收在里面（见 FormLayout 的 formatOnSurface）
 */
export function detailLabels(
  fields: FieldsByLayer,
  withRelations: boolean,
  withFormat: boolean,
): string[] {
  return [
    ...fields.work.map((field) => field.label),
    ...(withRelations ? ["关联"] : []),
    ...(withFormat ? ["形态"] : []),
    ...fields.edition.map((field) => field.label),
    ...fields.item.map((field) => field.label),
    "盒子",
    "标签",
  ];
}

/**
 * 错误不在“更多信息”里的那些字段的键：摆在明面上的必填字段，和摆在明面上的形态。
 * 备注和照片也在明面上，可它们写错了服务器是用一句话回的（见 SaveState 的 error），不在这里。
 * 其余的错都算里面的：收着的时候里面出了错，表单会把它摊开（见 use-item-form.ts 的 errorInside）。
 */
export function outsideErrorKeys(layout: FormLayout): Set<string> {
  return new Set([
    ...(layout.formatOnSurface ? ["edition.format"] : []),
    ...LAYERS.flatMap((layer) =>
      layout.required[layer].map((field) => `${layer}.${field.key}`),
    ),
  ]);
}
