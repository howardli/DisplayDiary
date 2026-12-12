"use client";

// 盒子页面里的子盒子区（见 box-page.tsx）：排在藏品上方，用和首页一样的盒子格子；
// 整理时支持拖动排同级先后、“移到…”（含移回首页）、重命名和删除，并挂着盒内的新建/改名/删除弹窗。
import { useState } from "react";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { DndContext, DragOverlay, closestCenter } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import { createAreaAction } from "@/lib/areas/actions";
import { boxHref } from "@/lib/areas/links";
import type { AreaResult, BoxOption } from "@/lib/areas/model";
import { deleteTargetsOf, reparentTargetsOf } from "@/lib/areas/tree";
import { boxesGridClass } from "@/components/shared/page-bits";
import { DraggedTile } from "./arrange-bits";
import { DeleteBoxDialog, NewBoxDialog, RenameBoxDialog } from "./box-dialogs";
import { boxMoveOptionsOf } from "./box-moves";
import { BoxTile, type HomeBox } from "./box-tile";
import { SortableBoxTile } from "./sortable-box-tile";
import type { Sensors } from "./use-arranging";

type ChildDialog =
  | null
  | { kind: "rename"; box: HomeBox }
  | { kind: "delete"; box: HomeBox };

interface ChildBoxesSectionProps {
  // 当前父盒子的编号与名字（未装盒没有子盒子，不会渲染新建弹窗）
  parentId: string | null;
  parentName: string;
  shown: HomeBox[];
  allBoxes: BoxOption[];
  // 正在整理
  active: boolean;
  // 下面同时还有直接藏品时，给两块各加一行小标题区分
  withHeading: boolean;
  // 是否打开“新建子盒”弹窗
  creating: boolean;
  onCreatingChange: (open: boolean) => void;
  sensors: Sensors;
  activeBox: HomeBox | undefined;
  overlayWidth: number | undefined;
  onDragStart: (event: DragStartEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
  onDragCancel: () => void;
  onMove: (boxId: string, choice: string) => void;
  onRename: (boxId: string, name: string) => Promise<AreaResult>;
  onDelete: (boxId: string, moveTo?: string | null) => Promise<AreaResult>;
}

/** 盒子页面里的子盒子区与新建/重命名/删除弹窗。 */
export function ChildBoxesSection({
  parentId,
  parentName,
  shown,
  allBoxes,
  active,
  withHeading,
  creating,
  onCreatingChange,
  sensors,
  activeBox,
  overlayWidth,
  onDragStart,
  onDragEnd,
  onDragCancel,
  onMove,
  onRename,
  onDelete,
}: ChildBoxesSectionProps) {
  const [dialog, setDialog] = useState<ChildDialog>(null);
  const close = () => setDialog(null);

  const grid =
    shown.length > 0 ? (
      <ul className={boxesGridClass}>
        {shown.map((box) =>
          active ? (
            <SortableBoxTile
              key={box.id}
              box={box}
              // 子盒子永远可以把自己移回首页顶层，也可以移进其他非自身非后代的盒子
              moveOptions={boxMoveOptionsOf(reparentTargetsOf(allBoxes, box.id), true)}
              onMove={(choice) => onMove(box.id, choice)}
              onRename={() => setDialog({ kind: "rename", box })}
              onDelete={() => setDialog({ kind: "delete", box })}
            />
          ) : (
            <li key={box.id} className="flex flex-col">
              <BoxTile data={box} href={boxHref(box.id)} />
            </li>
          ),
        )}
      </ul>
    ) : null;

  return (
    <>
      {grid && (
        <section className="flex flex-col gap-3">
          {withHeading && <h2 className="label-caps">子盒子</h2>}
          {active ? (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              onDragCancel={onDragCancel}
            >
              <SortableContext items={shown.map((box) => box.id)} strategy={rectSortingStrategy}>
                {grid}
              </SortableContext>
              <DragOverlay dropAnimation={{ duration: 160 }}>
                {activeBox && (
                  <DraggedTile width={overlayWidth}>
                    <BoxTile data={activeBox} href={boxHref(activeBox.id)} />
                  </DraggedTile>
                )}
              </DragOverlay>
            </DndContext>
          ) : (
            grid
          )}
        </section>
      )}

      {parentId !== null && (
        <NewBoxDialog
          open={creating}
          onOpenChange={onCreatingChange}
          parentName={parentName}
          onCreate={(name) => createAreaAction(name, { parentId })}
        />
      )}

      {dialog?.kind === "rename" && (
        <RenameBoxDialog
          onOpenChange={close}
          currentName={dialog.box.name}
          onRename={(name) => onRename(dialog.box.id, name)}
        />
      )}

      {dialog?.kind === "delete" && (
        <DeleteBoxDialog
          onOpenChange={close}
          name={dialog.box.name}
          directItemCount={dialog.box.directCount}
          childBoxCount={dialog.box.childCount}
          others={deleteTargetsOf(allBoxes, dialog.box.id).map((box) => ({
            id: box.id,
            label: box.path,
          }))}
          onDelete={(moveTo) => onDelete(dialog.box.id, moveTo)}
        />
      )}
    </>
  );
}
