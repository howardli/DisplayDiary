"use client";

// 盒子里直接子盒子的整理状态（见 box-page.tsx）：拖动排先后、跨层“移到…”、重命名和删除。
// 只管状态和操作，不画东西；画和弹窗在 child-boxes-section.tsx。
import { useState } from "react";
import type { DragEndEvent } from "@dnd-kit/core";
import {
  deleteAreaAction,
  moveAreaAction,
  renameAreaAction,
  reparentAreaAction,
} from "@/lib/areas/actions";
import type { AreaResult } from "@/lib/areas/model";
import { insertAt } from "@/lib/areas/order";
import { boxTargetOf } from "./box-moves";
import type { HomeBox } from "./box-tile";
import { useArranging } from "./use-arranging";

/**
 * 某个盒子里的直接子盒子整理钩子。
 * 子盒子按手动顺序排，拖动可调先后；“移到…”可以把子盒子移到首页或其他非后代盒子里。
 */
export function useChildBoxes(server: HomeBox[]) {
  const [names, setNames] = useState<Record<string, string>>({});
  const arranging = useArranging(server, () => setNames({}));
  const { setOrder, resetOrder, finishDrag, latest, dispatch, runAction } = arranging;

  const shown = arranging.shown.map((box) => ({ ...box, name: names[box.id] ?? box.name }));

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    finishDrag();
    if (!over || over.id === active.id) return;
    const ids = latest.current.map((box) => box.id);
    const target = ids.indexOf(String(over.id));
    if (target < 0) return;
    const id = String(active.id);
    setOrder(() => insertAt(ids, id, target));
    dispatch(async () => {
      const result = await moveAreaAction(id, target);
      if (!result.ok) {
        resetOrder();
        throw new Error(result.error);
      }
    });
  };

  const handleDragCancel = () => {
    finishDrag();
    resetOrder();
  };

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

  const handleRename = async (boxId: string, name: string): Promise<AreaResult> => {
    let result: AreaResult = { ok: false, error: "没有保存成功，请稍后再试" };
    await runAction(async () => {
      result = await renameAreaAction(boxId, name);
      if (result.ok) setNames((previous) => ({ ...previous, [boxId]: name }));
    });
    return result;
  };

  const handleDelete = async (boxId: string, moveTo?: string | null): Promise<AreaResult> => {
    let result: AreaResult = { ok: false, error: "没有删除成功，请稍后再试" };
    await runAction(async () => {
      result = await deleteAreaAction(boxId, moveTo);
      if (result.ok) setOrder((previous) => previous.filter((entry) => entry !== boxId));
    });
    return result;
  };

  const stopArranging = () => {
    arranging.stopArranging();
    setNames({});
  };

  return {
    ...arranging,
    shown,
    stopArranging,
    handleDragEnd,
    handleDragCancel,
    handleMove,
    handleRename,
    handleDelete,
  };
}
