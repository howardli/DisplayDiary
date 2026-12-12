"use client";

// 首页的盒子按什么先后排（见 boxes-home.tsx）：平时按“排序”选的方式（手动排列、最近新建、名称）；
// 整理时随时都能拖着排先后，也能用“移到…”把顶层盒子放进别的盒子里。
// 和盒子里整理藏品一样：先改本地的顺序，每改一步就交给服务器存（见 use-arranging.ts）。只管状态和操作，不画东西。
import { useState } from "react";
import type { DragEndEvent } from "@dnd-kit/core";
import { moveAreaAction, reparentAreaAction, setBoxSortAction } from "@/lib/areas/actions";
import { insertAt, type BoxSort } from "@/lib/areas/order";
import { boxTargetOf } from "./box-moves";
import type { HomeBox } from "./box-tile";
import { useArranging } from "./use-arranging";

/**
 * server 是服务器给的顶层盒子，已经按 boxSort 排好。
 * 除了 useArranging 给的那些（见 use-arranging.ts），还多这几样：
 *   sort        现在按什么排。刚改的、还没存到服务器上的也算
 *   changeSort  改成按什么排
 *   handleMove  选了盒子下“移到…”里的一项，把盒子放进别的盒子里
 *   handleDragEnd、handleDragCancel  拖着排先后的松手和取消
 */
export function useBoxOrder(server: HomeBox[], boxSort: BoxSort, onSynced?: () => void) {
  // 刚改的排序先记在这儿，下拉框马上显示新的；服务器把排好的盒子送回来之后就用它的
  const [sortDraft, setSortDraft] = useState<BoxSort | null>(null);

  const arranging = useArranging(server, () => {
    onSynced?.();
    setSortDraft(null);
  });
  const { setOrder, resetOrder, finishDrag, latest, dispatch } = arranging;

  const sort = sortDraft ?? boxSort;

  const changeSort = (next: BoxSort) => {
    if (next === sort) return;
    setSortDraft(next);
    dispatch(async () => {
      const result = await setBoxSortAction(next);
      if (!result.ok) {
        setSortDraft(null);
        throw new Error(result.error);
      }
    });
  };

  // 落在哪个盒子上，就排到它的位置上。自动排时拖了之后以拖完的顺序为准，排序改成手动排列
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    finishDrag();
    if (!over || over.id === active.id) return;
    const ids = latest.current.map((box) => box.id);
    const target = ids.indexOf(String(over.id));
    if (target < 0) return;
    const id = String(active.id);
    setOrder(() => insertAt(ids, id, target));
    if (sort !== "manual") setSortDraft("manual");
    dispatch(async () => {
      const result = await moveAreaAction(id, target);
      if (!result.ok) {
        resetOrder();
        setSortDraft(null);
        throw new Error(result.error);
      }
    });
  };

  // 把顶层盒子移进另一个盒子里：先从首页移除，服务器失败（比如目标里已有同名盒子）时恢复并报错
  const handleMove = (boxId: string, choice: string) => {
    const target = boxTargetOf(choice);
    if (!target) return;
    setOrder((previous) => previous.filter((id) => id !== boxId));
    dispatch(async () => {
      const result = await reparentAreaAction(boxId, target.parentId);
      if (!result.ok) {
        resetOrder();
        throw new Error(result.error);
      }
    });
  };

  // 拖到一半取消了（比如按了 Esc）：回到服务器上的顺序
  const handleDragCancel = () => {
    finishDrag();
    resetOrder();
  };

  return {
    ...arranging,
    sort,
    changeSort,
    handleMove,
    handleDragEnd,
    handleDragCancel,
  };
}
