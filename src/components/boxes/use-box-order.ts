"use client";

// 首页的盒子按什么先后排（见 boxes-home.tsx）：平时按“排序”选的方式（手动排列、最近新建、名称）；
// 整理时随时都能拖着排先后、上移、下移。和盒子里整理藏品一样：先改本地的顺序，每改一步就交给服务器存
// （见 use-arranging.ts 的 useArranging）。只管状态和操作，不画东西。
//
// 顺序只有一条规矩：看到的顺序就是顺序。盒子是自动排的时候挪了，看到的顺序加上这一下就成了新的顺序，
// 排序变成手动排列。服务器按同一个规矩存（见 src/lib/areas/mutations.ts 的 moveArea）。
import { useState } from "react";
import type { DragEndEvent } from "@dnd-kit/core";
import { moveAreaAction, setBoxSortAction } from "@/lib/areas/actions";
import { insertAt, type BoxSort } from "@/lib/areas/order";
import type { HomeBox } from "./box-tile";
import { useArranging } from "./use-arranging";

/**
 * server 是服务器给的盒子，已经按 boxSort 排好。
 * 除了 useArranging 给的那些（见 use-arranging.ts），还多这几样：
 *   sort        现在按什么排。刚改的、还没存到服务器上的也算
 *   changeSort  改成按什么排
 *   shift       上移、下移一格
 *   handleDragEnd、handleDragCancel  拖着排先后的松手和取消
 *
 * onSynced 在拿服务器的数据校准本地时调用：调用方自己记着的、同样“服务器回来就该放掉”的东西放在这里放。
 */
export function useBoxOrder(server: HomeBox[], boxSort: BoxSort, onSynced?: () => void) {
  // 刚改的排序先记在这儿，下拉框马上显示新的；服务器把排好的盒子送回来之后就用它的
  const [sortDraft, setSortDraft] = useState<BoxSort | null>(null);

  const arranging = useArranging(server, () => {
    onSynced?.();
    setSortDraft(null);
  });
  const { order, setOrder, resetOrder, finishDrag, latest, dispatch } = arranging;

  const sort = sortDraft ?? boxSort;

  const changeSort = (next: BoxSort) => {
    if (next === sort) return;
    setSortDraft(next);
    dispatch(() => setBoxSortAction(next));
  };

  /**
   * 把盒子挪到 ids（现在看到的那几个盒子的先后）的第 target 位。
   * 盒子是自动排的时候，挪了之后看到的顺序加上这一下就是新的顺序，排序也就成了手动排列：
   * 下拉框这边先改过来，服务器那边的改法一样。
   */
  const moveTo = (ids: string[], boxId: string, target: number) => {
    if (target < 0) return;
    setOrder(() => insertAt(ids, boxId, target));
    if (sort !== "manual") setSortDraft("manual");
    dispatch(() => moveAreaAction(boxId, target));
  };

  // 上下移一格
  const shift = (boxId: string, direction: -1 | 1) => {
    const index = order.indexOf(boxId);
    const target = index < 0 ? -1 : Math.max(0, Math.min(index + direction, order.length - 1));
    if (target === index) return;
    moveTo(order, boxId, target);
  };

  // 落在哪个盒子上，就排到它的位置上
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    finishDrag();
    if (!over || over.id === active.id) return;
    const ids = latest.current.map((box) => box.id);
    moveTo(ids, String(active.id), ids.indexOf(String(over.id)));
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
    shift,
    handleDragEnd,
    handleDragCancel,
  };
}
