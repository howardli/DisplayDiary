"use client";

import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { DragEndEvent } from "@dnd-kit/core";
import {
  createAreaAction,
  deleteAreaAction,
  moveAreaAction,
  renameAreaAction,
} from "@/lib/areas/actions";
import { insertAt } from "@/lib/areas/order";
import type { BoxTileData, HomeBox } from "./box-tile";
import { ArrangeBar, ArrangeButton } from "./arrange-bits";
import { BoxGrid, SortableBoxGrid } from "./home-box-grid";
import { DeleteBoxDialog, NewBoxDialog, RenameBoxDialog } from "./box-dialogs";
import { useArranging } from "./use-arranging";

interface BoxesHomeProps {
  title: string;
  boxes: HomeBox[];
  // 还没放进任何盒子的藏品。没有就不占一格
  unassigned: { count: number; preview: BoxTileData["preview"] };
  categories: { id: string; label: string }[];
  // 顶上那一行里的搜索和筛选。一件藏品都没有时是 null
  toolbar: ReactNode;
  // 搜索或者筛选时的平铺列表。有它就不显示盒子，也没有整理。
  // 它和盒子放在同一个壳里，搜索那一行在两种情况下是同一个，换了条件开着的那一块才不会重新画一遍
  flat?: ReactNode;
}

type DialogState =
  | null
  | { kind: "new" }
  | { kind: "rename"; box: HomeBox }
  | { kind: "delete"; box: HomeBox };

/**
 * 首页：一个个盒子排成格子，点开一个就是它里面的东西。最后固定一格“新建盒子”。
 * 平时只是把盒子列出来；点“整理”之后可以拖着排盒子的先后，也可以上移、下移、重命名、删除。
 * 盒子里面藏品的顺序不在这儿管，进到那个盒子里整理。
 */
export function BoxesHome({ title, boxes, unassigned, categories, toolbar, flat }: BoxesHomeProps) {
  // 刚改过的名字先记在这儿，服务器把新名字送回来之前先这么显示
  const [names, setNames] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<DialogState>(null);

  const {
    shown: ordered,
    order,
    activeId,
    overlayWidth,
    saving,
    arranging,
    sensors,
    latest,
    startArranging,
    stopArranging: stop,
    setOrder,
    resetOrder,
    finishDrag,
    handleDragStart,
    dispatch,
    runAction,
  } = useArranging(boxes, () => setNames({}));
  const shown = ordered.map((box) => ({ ...box, name: names[box.id] ?? box.name }));
  const activeBox = shown.find((box) => box.id === activeId);
  // 搜索、筛选时是平铺的列表，没有盒子可整理
  const active = arranging && flat === undefined;

  // 上下移一格
  const shift = (boxId: string, direction: -1 | 1) => {
    const index = order.indexOf(boxId);
    if (index < 0) return;
    const target = Math.max(0, Math.min(index + direction, order.length - 1));
    if (target === index) return;
    setOrder(() => insertAt(order, boxId, target));
    dispatch(() => moveAreaAction(boxId, target));
  };

  // 落在哪个盒子上，就排到它的位置上
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    finishDrag();
    if (!over || over.id === active.id) return;
    const id = String(active.id);
    const order = latest.current.map((box) => box.id);
    const target = order.indexOf(String(over.id));
    if (target < 0) return;
    setOrder(() => insertAt(order, id, target));
    dispatch(() => moveAreaAction(id, target));
  };
  const handleDragCancel = () => {
    finishDrag();
    resetOrder();
  };

  // 操作都已经存完了，本地记的顺序放掉；刚改过的名字也一样，服务器送回来的是什么就显示什么
  const stopArranging = () => {
    stop();
    setNames({});
  };

  return (
    <>
      <ArrangeBar active={active} className="flex items-center gap-4 sm:gap-6">
        <h1 className="max-sm:sr-only shrink-0 font-serif text-2xl leading-tight font-medium tracking-wide sm:text-[1.75rem]">
          {title}
        </h1>
        {toolbar}
        {flat === undefined && (
          <div className="ml-auto flex shrink-0 items-center">
            {/* 整理的时候即使把盒子全删光了，也要留着这个按钮，不然退不出整理状态 */}
            {(active || boxes.length > 0) && (
              <ArrangeButton
                active={active}
                saving={saving}
                onStart={startArranging}
                onStop={stopArranging}
              />
            )}
          </div>
        )}
      </ArrangeBar>

      {active && (
        <p
          role="status"
          className="rounded-2xl bg-gold/10 px-4 py-2.5 text-sm leading-relaxed text-muted-foreground"
        >
          按住手柄拖动可以排盒子的先后；要挪动盒子里的藏品，进到那个盒子里整理。
        </p>
      )}

      {/* 录入只能在盒子里进行，所以先得有一个盒子。下面紧接着就是“新建盒子”那一格 */}
      {boxes.length === 0 && unassigned.count === 0 && flat === undefined && (
        <div className="flex flex-col items-center gap-3 rounded-3xl bg-foreground/[0.03] px-6 py-12 text-center">
          <p className="font-serif text-2xl">还没有盒子</p>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
            先建一个盒子，再把喜欢的小物收进去。点开盒子，里面就能录入。
          </p>
        </div>
      )}

      {flat ??
        (active ? (
          <SortableBoxGrid
            shown={shown}
            unassigned={unassigned}
            onNew={() => setDialog({ kind: "new" })}
            sensors={sensors}
            activeBox={activeBox}
            overlayWidth={overlayWidth}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
            onShift={shift}
            onRename={(box) => setDialog({ kind: "rename", box })}
            onDelete={(box) => setDialog({ kind: "delete", box })}
          />
        ) : (
          <BoxGrid
            shown={shown}
            unassigned={unassigned}
            onNew={() => setDialog({ kind: "new" })}
          />
        ))}

      <HomeBoxDialogs
        dialog={dialog}
        setDialog={setDialog}
        boxes={boxes}
        unassigned={unassigned}
        categories={categories}
        setNames={setNames}
        setOrder={setOrder}
        runAction={runAction}
      />
    </>
  );
}

/** 首页上盒子相关的三个弹窗，打开的是哪一个由 dialog 说：新建、改名、删除。 */
function HomeBoxDialogs({
  dialog,
  setDialog,
  boxes,
  unassigned,
  categories,
  setNames,
  setOrder,
  runAction,
}: {
  dialog: DialogState;
  setDialog: Dispatch<SetStateAction<DialogState>>;
  boxes: HomeBox[];
  unassigned: BoxesHomeProps["unassigned"];
  categories: BoxesHomeProps["categories"];
  setNames: Dispatch<SetStateAction<Record<string, string>>>;
  // 整理中删掉一个盒子：先把它从本地的顺序里拿走
  setOrder: (update: (previous: string[]) => string[]) => void;
  runAction: (work: () => Promise<unknown>) => Promise<void>;
}) {
  return (
    <>
    <NewBoxDialog
      open={dialog?.kind === "new"}
      onOpenChange={(open) => {
        if (!open) setDialog(null);
      }}
      categories={categories}
      unassignedCount={unassigned.count}
      onCreate={async (name, categoryId) => {
        const result = await createAreaAction(name, categoryId);
        return result.ok ? { ok: true } : { ok: false, error: result.error };
      }}
    />

    {dialog?.kind === "rename" && (
      <RenameBoxDialog
        open
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        currentName={dialog.box.name}
        onRename={async (name) => {
          const id = dialog.box.id;
          const result = await renameAreaAction(id, name);
          if (result.ok) {
            // 服务器上的数据回来之前先在本地把名字改了
            setNames((previous) => ({ ...previous, [id]: name }));
          }
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
      />
    )}

    {dialog?.kind === "delete" && (
      <DeleteBoxDialog
        open
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        name={dialog.box.name}
        itemCount={dialog.box.count}
        // 里面还有东西时要先选一个挪过去的盒子
        others={boxes
          .filter((box) => box.id !== dialog.box.id)
          .map((box) => ({ id: box.id, name: box.name }))}
        onDelete={async (moveTo) => {
          const id = dialog.box.id;
          setDialog(null);
          setOrder((previous) => previous.filter((entry) => entry !== id));
          await runAction(() => deleteAreaAction(id, moveTo));
        }}
      />
    )}
    </>
  );
}
