"use client";

// 一个盒子里藏品的排序与整理状态（见 box-page.tsx），和首页的 use-box-order.ts 对应：
// 管拖动排序、“移到…”挪去别的盒子、切换盒子排序方式，只管状态和操作，不画东西。
import { useState } from "react";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { placeItemAction, setAreaSortAction } from "@/lib/areas/actions";
import type { Placement } from "@/lib/areas/model";
import { insertAt, type AreaSort } from "@/lib/areas/order";
import type { BoxCard } from "./box-content";
import { targetOf } from "./box-moves";
import { useArranging } from "./use-arranging";

/**
 * 盒子里藏品的整理钩子。
 * box.id 为 null 时是“未装盒”：没有自己的排序，也不能拖着调顺序，只能通过“移到…”放进某个盒子。
 */
export function useBoxItems(
  box: { id: string | null; sort: AreaSort | null },
  cards: BoxCard[],
) {
  // 刚改的排序方式先记在这儿，下拉框马上显示新的；服务器把排好的卡片送回来之后就用它的
  const [sortDraft, setSortDraft] = useState<AreaSort | null>(null);
  // 拖起来的是第几张：松手时和落点比一比，落在原地就什么都不用存
  const [dragOrigin, setDragOrigin] = useState<number | null>(null);

  const arranging = useArranging(cards, () => setSortDraft(null));
  const { setOrder, resetOrder, handleDragStart: dragStart, finishDrag, latest, dispatch } = arranging;

  const sort = box.sort === null ? null : (sortDraft ?? box.sort);
  const sortable = sort !== null;

  // 一件藏品在这个盒子里挪到第 index 位（拖着换位置），或者挪到别的盒子的最后（“移到…”）。
  const moveCard = (cardId: string, target: Placement) => {
    const inside = target.areaId === box.id;
    setOrder((previous) =>
      inside ? insertAt(previous, cardId, target.index) : previous.filter((id) => id !== cardId),
    );
    // 在自己的盒子里换位置，而这个盒子是自动排的：看到的顺序加上这一下就成了盒子的顺序，排序变成手动排列。
    if (inside && sort !== "manual") setSortDraft("manual");
    dispatch(async () => {
      const result = await placeItemAction(cardId, target);
      if (!result.ok) {
        resetOrder();
        setSortDraft(null);
        throw new Error(result.error);
      }
    });
  };

  const handleDragStart = (event: DragStartEvent) => {
    setDragOrigin(latest.current.findIndex((card) => card.id === String(event.active.id)));
    dragStart(event);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const origin = dragOrigin;
    finishDrag();
    setDragOrigin(null);
    if (!over || origin === null || origin < 0) {
      resetOrder();
      return;
    }
    const index = latest.current.findIndex((card) => card.id === String(over.id));
    if (index < 0 || index === origin || box.id === null) return;
    moveCard(id, { areaId: box.id, index });
  };

  const handleDragCancel = () => {
    finishDrag();
    setDragOrigin(null);
    resetOrder();
  };

  const handleMove = (cardId: string, choice: string) => {
    const to = targetOf(choice);
    if (to) moveCard(cardId, to);
  };

  const changeSort = (next: AreaSort) => {
    const id = box.id;
    if (id === null || sort === next) return;
    setSortDraft(next);
    dispatch(async () => {
      const result = await setAreaSortAction(id, next);
      if (!result.ok) {
        setSortDraft(null);
        throw new Error(result.error);
      }
    });
  };

  return {
    ...arranging,
    sort,
    sortable,
    handleDragStart,
    handleDragEnd,
    handleDragCancel,
    handleMove,
    changeSort,
  };
}
