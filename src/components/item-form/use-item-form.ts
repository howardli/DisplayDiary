"use client";

// 录入表单的状态与生命周期：表单内容、类别和模板清单、“更多信息”开合、提交结果与卸载重置。
// 牵动多处状态的操作（换类别、选版本、换版本等）在同目录 use-form-actions.ts。
import { useActionState, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { photoParam } from "@/lib/add/flow";
import { addHref } from "@/lib/areas/links";
import { FREE_CATEGORY_ID, type CategoryInfo } from "@/lib/categories/model";
import type { SaveState } from "@/lib/items/actions";
import { FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { Layer, TemplateDef } from "@/lib/templates/definition";
import { TemplateSet, type TemplateInfo } from "@/lib/templates/model";
import type { FieldValue } from "@/components/item-form/fields/values";
import type { PhotoDraft } from "@/components/item-form/photo/photo-draft";
import {
  filledDates,
  filledDetails,
  layoutOf,
  outsideErrorKeys,
  type FormLayout,
} from "./form-layout";
import { toFormState, type FormInitial, type FormState } from "./form-state";
import { useFormActions, type FormActions } from "./use-form-actions";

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

  // 删掉（或录入时隐藏）当前正选着的类别后，退回自由添加，避免表单看起来像自由添加却仍提交已删类别编号
  const updateList = (next: CategoryInfo[]) => {
    setList(next);
    if (!form.category || form.category === FREE_CATEGORY_ID) return;
    const found = next.find((item) => item.id === form.category);
    if (!found || (form.mode !== "edit" && found.hidden)) {
      const fallback = next.find((item) => item.id === FREE_CATEGORY_ID);
      if (fallback) actions.changeCategory(fallback);
    }
  };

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
    setList: updateList,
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
