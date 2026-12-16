"use client";

// “管理类别”里对类别的操作：改字段、改名、藏起来或者放出来、上下挪、删除（见 category-dialogs.tsx）。
// 一次只做一个（做的时候别的按钮先禁用），出了错记下来，显示在弹窗底下。
// 一个类别一个模板：类别改名、删除时模板跟着动，所以这里也管着浏览器里那份模板清单。
import { useState } from "react";
import { useAsyncAction } from "@/components/shared/use-async-action";
import { moveMatching } from "@/lib/core/list";
import { moveCategoryAction } from "@/lib/categories/actions";
import type { CategoryInfo } from "@/lib/categories/model";
import { withTemplate, type TemplateInfo } from "@/lib/templates/model";

export type Outcome = { ok: true } | { ok: false; error: string };

/** 正在改名的那个类别。 */
interface Renaming {
  id: string;
  name: string;
}

/** 管理时的一套状态和操作，交给清单里的每一行用（见 manage-rows.tsx）。 */
export interface CategoryActions {
  // 哪一项正在改：它的编号。没有时是 null
  busy: string | null;
  renaming: Renaming | null;
  setRenaming: (renaming: Renaming | null) => void;
  // 点过一次删除的，要再确认一次：类别的编号
  confirming: string | null;
  setConfirming: (id: string | null) => void;
  error: string | null;
  run: (id: string, action: () => Promise<Outcome | void>) => Promise<void>;
  replace: (category: CategoryInfo, template?: TemplateInfo) => void;
  // 类别删掉了，它的模板跟着删了：清单里把模板也拿掉
  forget: (category: CategoryInfo, template: TemplateInfo | undefined) => void;
  move: (id: string, direction: -1 | 1) => void;
}

export function useManageCategories({
  categories,
  onCategoriesChange,
  templates,
  onTemplatesChange,
}: {
  categories: CategoryInfo[];
  onCategoriesChange: (next: CategoryInfo[]) => void;
  templates: TemplateInfo[];
  onTemplatesChange: (next: TemplateInfo[]) => void;
}): CategoryActions {
  const { error, setError, run: runAsync } = useAsyncAction("没有改成功，请稍后再试");
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  // 点过一次删除的，要再确认一次：类别的编号
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (id: string, action: () => Promise<Outcome | void>) => {
    setBusy(id);
    try {
      const result = await runAsync(action, { log: "没有改成功" });
      if (result && !result.ok) setError(result.error);
    } finally {
      setBusy(null);
    }
  };

  // 改了名的类别带着改了名的模板（两个名字始终一样，见服务器上的 renameCategory）
  const replace = (category: CategoryInfo, template?: TemplateInfo) => {
    onCategoriesChange(categories.map((item) => (item.id === category.id ? category : item)));
    if (template) onTemplatesChange(withTemplate(templates, template));
  };

  const forget = (category: CategoryInfo, template: TemplateInfo | undefined) => {
    onCategoriesChange(categories.filter((item) => item.id !== category.id));
    if (template) onTemplatesChange(templates.filter((item) => item.id !== template.id));
  };

  // 和服务器上的挪法一样：只在选了模板的类别之间换位置；保存失败（含登录过期）时滚回原顺序
  const move = (id: string, direction: -1 | 1) => {
    const from = categories.findIndex((item) => item.id === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= categories.length) return;
    const previous = categories;
    onCategoriesChange(moveMatching(categories, (item) => item.id === id, direction));
    void run(id, async () => {
      const result = await moveCategoryAction(id, direction);
      if (!result.ok) onCategoriesChange(previous);
      return result;
    });
  };

  return {
    error,
    renaming,
    setRenaming,
    confirming,
    setConfirming,
    busy,
    run,
    replace,
    forget,
    move,
  };
}
