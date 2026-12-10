"use client";

// 录入表单的状态和操作：表单内容、类别和模板的清单、“更多信息”开没开、提交的结果，
// 以及换类别、选版本、换到别的版本上这些会牵动多处内容的操作（怎么变见 form-transitions.ts）。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { photoParam } from "@/lib/add/flow";
import { addHref } from "@/lib/areas/links";
import {
  categoryForTemplate,
  FREE_CATEGORY_ID,
  type CategoryInfo,
} from "@/lib/categories/model";
import type { SaveState } from "@/lib/items/actions";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import { TemplateSet, type TemplateInfo } from "@/lib/templates/model";
import { FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { Format, Layer, TemplateDef } from "@/lib/templates/definition";
import type { FieldValue } from "@/components/item-form/fields/field-input";
import { filledDates, filledDetails, layoutOf, outsideErrorKeys, type FormLayout } from "./form-layout";
import {
  afterCategoryChange,
  anotherPicked,
  baseChosen,
  choosingWhileEditing,
  editionPicked,
  editionPickedWhileEditing,
  formatChosen,
  newStarted,
  ownVersionStarted,
  switchStarted,
  titleChanged,
  versionRepointed,
  workPicked,
} from "./form-transitions";
import {
  toFormState,
  type EditionBase,
  type FormInitial,
  type FormState,
} from "./form-state";
import type { PhotoDraft } from "@/components/item-form/photo/photo-draft";

export type ItemFormAction = (state: SaveState, formData: FormData) => Promise<SaveState>;

/** 表单的状态和操作，表单的各个部分都从这里拿。 */
export interface ItemFormUi extends FormActions {
  form: FormState;
  // 选中的类别用的模板，连同它实际用的字段
  template: TemplateDef;
  // 表单上出什么（见 form-layout.ts）
  layout: FormLayout;
  selected: CategoryInfo | undefined;
  result: SaveState;
  pending: boolean;
  formAction: (formData: FormData) => void;
  // 某个字段的错。键是“层.字段名”
  errorFor: (key: string) => string | undefined;
  // “更多信息”里面有没有写得不对的地方
  errorInside: boolean;
  // “更多信息”里已经填了几项。收着的时候写在这个入口上，让人知道里面已经有东西
  filled: number;
  // 去别的页面重新搜的地址，照片和名字跟着走
  searchLink: string;
  list: CategoryInfo[];
  setList: (list: CategoryInfo[]) => void;
  templateList: TemplateInfo[];
  setTemplateList: (list: TemplateInfo[]) => void;
  detailsOpen: boolean;
  setDetailsOpen: (open: boolean) => void;
  openDetails: () => void;
  set: (patch: Partial<FormState>) => void;
  setLayer: (layer: Layer, key: string, value: FieldValue) => void;
  setCommon: (key: keyof FormState["common"], value: string) => void;
  setPhotos: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
  // 数字版的版本封面。最多一张，传进来的更新函数拿到的是现在那一张（或者空的）
  setEditionCover: (update: (previous: PhotoDraft[]) => PhotoDraft[]) => void;
  setCoverKey: (coverKey: string | null) => void;
  // 表单开始提交了：提交完页面藏起来时要把表单清干净
  markSubmitted: () => void;
}

/** 表单上几种会牵动多处内容的操作，怎么变见 form-transitions.ts。 */
interface FormActions {
  /** 换类别。null 是自由添加。 */
  changeCategory: (target: CategoryInfo | null) => void;
  // 在“形态”里选了一个。选中的目录版本没带形态时，选了就是照着它填一个自己的版本
  chooseFormat: (next: Format) => void;
  pickEdition: (edition: EditionLookup) => void;
  pickWork: (work: WorkLookup) => void;
  // 在选中的作品下自己填一个新版本；bases 是名下能照着填的版本
  newVersion: (bases?: EditionBase[]) => void;
  // 照着哪一个填：底子的资料预填进来，改哪儿留哪儿
  chooseBase: (baseId: string) => void;
  // “换一个版本”：有好几个版本时回到挑版本那一步；只有一个时，就是照着它填一个新的
  pickAnother: () => void;
  // 编辑时的“换成别的版本”：回到挑版本那一步。不换了就 keepVersion
  swapVersion: () => void;
  keepVersion: () => void;
  // 编辑时换到了别的版本上：藏品改挂着它
  repoint: (edition: EditionLookup) => void;
  // 改了标题：在已有的东西下填着的时候改回“新建”；编辑时就是改名
  changeTitle: (title: string) => void;
  // 点了联想底下的“新建《标题》”：名字就是它，其余的自己填
  createNew: (title: string) => void;
}

function useFormActions({
  form,
  template,
  selected,
  list,
  templateSet,
  set,
  setForm,
}: {
  form: FormState;
  template: TemplateDef;
  selected: CategoryInfo | undefined;
  list: CategoryInfo[];
  templateSet: TemplateSet;
  set: (patch: Partial<FormState>) => void;
  setForm: (update: (previous: FormState) => FormState) => void;
}): FormActions {
  const editing = form.id !== undefined;
  // 编辑时回到挑版本那一步之前的样子：不换了就原样回来（见 swapVersion、pickWork）
  const beforeSwap = useRef<FormState | null>(null);
  // 编辑时这件东西还没挂着作品：自由添加的正要改成书、唱片、游戏。也能从联想里选一个挂上去
  const attaching = (state: FormState) => state.id !== undefined && state.workId === undefined;

  const changeCategory = (target: CategoryInfo | null) => {
    const id = target?.id ?? FREE_CATEGORY_ID;
    if (id === form.category) return;
    // 刚新建的类别还没进清单，所以模板跟着类别一起传进来
    const next = templateSet.def(target?.templateId) ?? FREE_TEMPLATE;

    // 编辑时在用同一个模板的类别之间换，作品和版本都还能用，只改类别就行
    if (editing && target && selected?.templateId === target.templateId) {
      set({ category: id });
      return;
    }
    setForm(() => afterCategoryChange(form, id, next));
  };

  const chooseFormat = (next: Format) => setForm(() => formatChosen(form, template, next));

  /**
   * 选用一个现成的版本：作品和版本的信息都从它那里来，照片重新开始。
   * 它是另一类标品时，先换成它那个模板的类别：自由添加时贴了一个豆瓣链接，或者在“书籍”里贴了一张唱片的。
   * 从联想里点出来的不会是另一类，那里只列当前类别的作品。
   * 编辑一件还没挂着作品的东西（自由添加的改成书、唱片、游戏）时，是把它改挂到这个版本上，见 editionPickedWhileEditing。
   */
  const pickEdition = (edition: EditionLookup) => {
    if (edition.templateId !== selected?.templateId) {
      const target = categoryForTemplate(list, edition.templateId);
      if (target) changeCategory(target);
    }
    // 换类别那一步排在前面，这里拿到的是换完以后的状态
    setForm((previous) =>
      attaching(previous)
        ? editionPickedWhileEditing(previous, edition)
        : { ...previous, ...editionPicked(edition) },
    );
  };

  // 选中了一个作品：它有好几个版本时先挑是哪一个，只有一个就在它下面新增（见 workPicked）
  const pickWork = (work: WorkLookup) => {
    if (attaching(form)) {
      // 记下现在的样子：挑版本那一步的“不换了”回到还没选的时候
      beforeSwap.current = form;
      setForm(() => choosingWhileEditing(form, work));
      return;
    }
    set(workPicked(work, form));
  };

  // 挑版本的那一步点了“自己填”：它读到的版本清单带过来，都是能照着填的
  const newVersion = (bases: EditionBase[] = []) => set(ownVersionStarted(form, template, bases));
  const chooseBase = (baseId: string) => setForm(() => baseChosen(form, baseId));
  const pickAnother = () => setForm(() => anotherPicked(form, template));

  // 编辑时的“换成别的版本”：记下现在的样子，回到挑版本那一步。不换了就原样回来
  const swapVersion = () => {
    beforeSwap.current = form;
    setForm(() => switchStarted(form));
  };
  const keepVersion = () => {
    if (beforeSwap.current) setForm(() => beforeSwap.current!);
    beforeSwap.current = null;
  };
  const repoint = (edition: EditionLookup) => {
    beforeSwap.current = null;
    setForm(() => versionRepointed(form, edition));
  };
  const changeTitle = (title: string) => setForm(() => titleChanged(form, title));
  const createNew = (title: string) => setForm(() => newStarted(form, title));

  return {
    changeCategory,
    chooseFormat,
    pickEdition,
    pickWork,
    newVersion,
    chooseBase,
    pickAnother,
    swapVersion,
    keepVersion,
    repoint,
    changeTitle,
    createNew,
  };
}

export function useItemForm(
  action: ItemFormAction,
  initial: FormInitial,
  categories: CategoryInfo[],
  templates: TemplateInfo[],
): ItemFormUi {
  // 新建类别、改名之后清单会变，所以自己留一份
  const [list, setList] = useState(categories);
  // 改了模板的字段、新建了模板之后也一样
  const [templateList, setTemplateList] = useState(templates);
  const templateSet = new TemplateSet(templateList);
  const initialTemplate =
    templateSet.def(list.find((item) => item.id === initial.category)?.templateId) ?? FREE_TEMPLATE;
  const [form, setForm] = useState<FormState>(() => toFormState(initial, initialTemplate));

  const selected = list.find((item) => item.id === form.category);
  // 选中的类别用的模板，连同它实际用的字段。没有选，或者类别已经不在了，就按自由添加处理
  const template = templateSet.def(selected?.templateId) ?? FREE_TEMPLATE;
  const layout = layoutOf(form, template, selected);
  // “更多信息”收着还是摊开。编辑一件自己填过选填项的，先摊开让人看见填过的那些；
  // 从目录里带出来的资料不算，所以刚从目录里选中一样东西时它是收着的，页面上只有作品卡、照片、备注和保存
  const [detailsOpen, setDetailsOpen] = useState(() => filledDetails(form, layout.optional) > 0);
  const [result, formAction, pending] = useActionState<SaveState, FormData>(action, {});
  // 提交过、而且服务器没有把校验结果送回来，说明保存成功了。页面藏起来时把表单清干净
  const submitted = useRef(false);
  useEffect(() => {
    submitted.current = false;
  }, [result]);
  useLayoutEffect(() => {
    return () => {
      if (!submitted.current) return;
      submitted.current = false;
      setForm(toFormState(initial, initialTemplate));
      setList(categories);
      setTemplateList(templates);
      // 新的一张是空的，“更多信息”也收回去
      setDetailsOpen(false);
    };
    // 只在页面藏起来时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 摊开“更多信息”。给“第一次出现时摊开一次”的情况用（见 useWhenFirstTrue）：里面出了错，或者开始自己填版本、要选照着哪一个填
  const openDetails = useCallback(() => setDetailsOpen(true), []);

  // “更多信息”里面有没有错的：收在里面的字段被服务器指了出来。形态收在里面时，它的错也算里面
  const errorInside = Object.keys(result.fieldErrors ?? {}).some(
    (key) => !outsideErrorKeys(layout).has(key),
  );

  const set = (patch: Partial<FormState>) =>
    setForm((previous) => ({ ...previous, ...patch }));
  const setLayer = (layer: Layer, key: string, value: FieldValue) =>
    setForm((previous) => ({ ...previous, [layer]: { ...previous[layer], [key]: value } }));
  const setCommon = (key: keyof FormState["common"], value: string) =>
    setForm((previous) => ({ ...previous, common: { ...previous.common, [key]: value } }));

  const actions = useFormActions({
    form,
    template,
    selected,
    list,
    templateSet,
    set,
    setForm,
  });

  // 去别的页面找东西时，把已经传好的照片和名字带上，回来接着用。
  // 去目录里找，还是在这个盒子里录，照片和名字跟着走
  const uploadedIds = form.photos.flatMap((photo) =>
    photo.status === "done" && photo.mediaId ? [photo.mediaId] : [],
  );
  const searchLink = addHref(form.areaId, {
    photos: photoParam(uploadedIds),
    q: form.title.trim() || undefined,
  });

  return {
    form,
    template,
    layout,
    selected,
    result,
    pending,
    formAction,
    errorFor: (key: string) => result.fieldErrors?.[key],
    errorInside,
    filled: filledDetails(form, layout.optional) + filledDates(form),
    searchLink,
    list,
    setList,
    templateList,
    setTemplateList,
    detailsOpen,
    setDetailsOpen,
    openDetails,
    set,
    setLayer,
    setCommon,
    setPhotos: (update) => setForm((previous) => ({ ...previous, photos: update(previous.photos) })),
    setEditionCover: (update) =>
      setForm((previous) => ({
        ...previous,
        editionCover: update(previous.editionCover ? [previous.editionCover] : [])[0] ?? null,
      })),
    setCoverKey: (coverKey) => set({ coverKey }),
    markSubmitted: () => {
      submitted.current = true;
    },
    ...actions,
  };
}

/**
 * 条件第一次成立时做一件事（把“更多信息”摊开），之后不再管。这是 React 文档里“渲染时按 props 调整 state”的写法：
 * 条件刚变的那一次渲染会立刻重来一遍，不放在 effect 里。
 */
export function useWhenFirstTrue(condition: boolean, then: () => void) {
  const [seen, setSeen] = useState(false);
  if (condition !== seen) {
    setSeen(condition);
    if (condition) then();
  }
}
