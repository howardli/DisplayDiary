"use client";

// 录入表单里牵动多处状态的操作：换类别、换形态、选作品或版本、新建版本、换到别的版本、改标题。
// 从 use-item-form.ts 拆出来，把状态转换接线和表单生命周期分开，并行改不同区域时少撞文件。
import { useRef } from "react";
import {
  categoryForTemplate,
  FREE_CATEGORY_ID,
  type CategoryInfo,
} from "@/lib/categories/model";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import { FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { Format, TemplateDef } from "@/lib/templates/definition";
import { templateOf, type TemplateInfo, type TemplateSet } from "@/lib/templates/model";
import {
  afterCategoryChange,
  anotherPicked,
  baseChosen,
  choosingWhileEditing,
  editionPicked,
  editionPickedWhileEditing,
  formatChanged,
  newStarted,
  ownVersionStarted,
  switchStarted,
  titleChanged,
  versionRepointed,
  workPicked,
} from "./form-transitions";
import type { EditionBase, FormState } from "./form-state";

/** 表单上几种会牵动多处内容的操作，怎么变见 form-transitions.ts。 */
export interface FormActions {
  /**
   * 换类别。null 是自由添加。
   * fresh 是刚新建的那个类别用的模板：这次渲染手里的模板清单里还没有它，所以一起交过来
   * （见 category-picker.tsx 新建类别存好以后那一段）。
   */
  changeCategory: (target: CategoryInfo | null, fresh?: TemplateInfo) => void;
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

export function useFormActions({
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
  // 编辑时回到挑版本那一步之前的样子：不换了就原样回来（见 swapVersion、pickWork）
  const beforeSwap = useRef<FormState | null>(null);
  // 编辑时这件东西还没挂着作品：自由添加的正要改成书、唱片、游戏。也能从联想里选一个挂上去
  const attaching = (state: FormState) => state.id !== undefined && state.workId === undefined;

  // 一个类别一个模板，换了类别就是换了一套字段，表单从头来，只留下两边都有的那几样（见 afterCategoryChange）
  const changeCategory = (target: CategoryInfo | null, fresh?: TemplateInfo) => {
    const id = target?.id ?? FREE_CATEGORY_ID;
    if (id === form.category) return;
    // 清单里还没有的（刚连着类别一起建的）从交过来的那个算：表单从新类别重新开始，要按它的字段来
    const next = templateSet.def(target?.templateId) ?? templateOf(fresh) ?? FREE_TEMPLATE;
    setForm(() => afterCategoryChange(form, id, next));
  };

  const chooseFormat = (next: Format) => setForm(() => formatChanged(form, template, next));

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
    set(workPicked(work));
  };

  // 挑版本的那一步点了“自己填”：它读到的版本清单带过来，都是能照着填的（编辑时也支持，反悔可点“不换了”回来）
  const newVersion = (bases: EditionBase[] = []) => set(ownVersionStarted(form, bases));
  const chooseBase = (baseId: string) => setForm(() => baseChosen(form, baseId));
  const pickAnother = () => setForm(() => anotherPicked(form));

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
