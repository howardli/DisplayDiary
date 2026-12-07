"use client";

// “管理类别和模板”里对类别的操作：改名、藏起来或者放出来、上下挪、删除（见 category-dialogs.tsx）。
// 一次只做一个（做的时候别的按钮先禁用），出了错记下来，显示在弹窗底下。
import { useState } from "react";
import { moveCategoryAction } from "@/lib/categories/actions";
import type { CategoryInfo } from "@/lib/categories/model";

export type Outcome = { ok: true } | { ok: false; error: string };

/** 正在改名的那个类别。 */
export interface Renaming {
  id: string;
  name: string;
}

/** 管理时的一套状态和操作，交给清单里的每一行用（见 manage-rows.tsx）。 */
export interface CategoryActions {
  // 哪一项正在改：它的编号。没有时是 null
  busy: string | null;
  renaming: Renaming | null;
  setRenaming: (renaming: Renaming | null) => void;
  // 点过一次删除的，要再确认一次：类别的编号，或者模板的编号
  confirming: string | null;
  setConfirming: (id: string | null) => void;
  error: string | null;
  run: (id: string, action: () => Promise<Outcome | void>) => Promise<void>;
  replace: (category: CategoryInfo) => void;
  move: (id: string, direction: -1 | 1) => void;
}

export function useManageCategories(
  categories: CategoryInfo[],
  onCategoriesChange: (next: CategoryInfo[]) => void,
): CategoryActions {
  const [error, setError] = useState<string | null>(null);
  // 正在改名的那个类别
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  // 点过一次删除的，要再确认一次：类别的编号，或者模板的编号
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (id: string, action: () => Promise<Outcome | void>) => {
    setBusy(id);
    setError(null);
    try {
      const result = await action();
      if (result && !result.ok) setError(result.error);
    } catch (error) {
      console.error("没有改成功", error);
      setError("没有改成功，请稍后再试");
    } finally {
      setBusy(null);
    }
  };

  const replace = (category: CategoryInfo) =>
    onCategoriesChange(categories.map((item) => (item.id === category.id ? category : item)));

  // 和服务器上的挪法一样：只在选了模板的类别之间换位置
  const move = (id: string, direction: -1 | 1) => {
    const from = categories.findIndex((item) => item.id === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= categories.length) return;
    const next = [...categories];
    [next[from], next[to]] = [next[to], next[from]];
    onCategoriesChange(next);
    void run(id, () => moveCategoryAction(id, direction));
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
    move,
  };
}
