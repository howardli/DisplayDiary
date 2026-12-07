"use client";

// 首页的格子（见 boxes-home.tsx）：盒子按顺序排开，“未装盒”的那一格夹在里面，最后固定一格“新建盒子”。
// 整理时每个盒子能拖着排先后（见 sortable-box-tile.tsx），拖起来的那个跟着手指走。
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { DndContext, DragOverlay, closestCenter } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import { boxHref } from "@/lib/areas/links";
import { DraggedTile } from "./arrange-bits";
import { BoxTile, NewBoxTile, type BoxTileData, type HomeBox } from "./box-tile";
import { SortableBoxTile } from "./sortable-box-tile";
import type { Sensors } from "./use-arranging";

// 盒子的格子：手机上两列，电脑上三到四列
const gridClass = "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4";

interface GridProps {
  shown: HomeBox[];
  // 还没放进任何盒子的藏品
  unassigned: { count: number; preview: BoxTileData["preview"] };
  onNew: () => void;
}

/** 平时的格子。 */
export function BoxGrid({ shown, unassigned, onNew }: GridProps) {
  return (
    <ul className={gridClass}>
      {shown.map((box) => (
        <li key={box.id} className="flex flex-col">
          <BoxTile data={box} href={boxHref(box.id)} />
        </li>
      ))}
      <UnassignedTile unassigned={unassigned} />
      <li className="flex flex-col">
        <NewBoxTile onClick={onNew} />
      </li>
    </ul>
  );
}

/** 整理时的格子：和平时排得一样，但盒子能拖着排先后，拖起来的那个跟着手指走。 */
export function SortableBoxGrid({
  shown,
  unassigned,
  onNew,
  sensors,
  activeBox,
  overlayWidth,
  onDragStart,
  onDragEnd,
  onDragCancel,
  onShift,
  onRename,
  onDelete,
}: GridProps & {
  sensors: Sensors;
  // 正拖着的那个盒子
  activeBox: HomeBox | undefined;
  overlayWidth: number | undefined;
  onDragStart: (event: DragStartEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
  onDragCancel: () => void;
  onShift: (boxId: string, direction: -1 | 1) => void;
  onRename: (box: HomeBox) => void;
  onDelete: (box: HomeBox) => void;
}) {
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      <SortableContext items={shown.map((box) => box.id)} strategy={rectSortingStrategy}>
        <ul className={gridClass}>
          {shown.map((box, index) => (
            <SortableBoxTile
              key={box.id}
              box={box}
              isFirst={index === 0}
              isLast={index === shown.length - 1}
              onShift={(direction) => onShift(box.id, direction)}
              onRename={() => onRename(box)}
              onDelete={() => onDelete(box)}
            />
          ))}
          <UnassignedTile unassigned={unassigned} />
          <li className="flex flex-col">
            <NewBoxTile onClick={onNew} />
          </li>
        </ul>
      </SortableContext>
      <DragOverlay dropAnimation={{ duration: 160 }}>
        {activeBox && (
          <DraggedTile width={overlayWidth}>
            <BoxTile data={activeBox} href={boxHref(activeBox.id)} />
          </DraggedTile>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/** “未装盒”的那一格。没有还没装盒的藏品就不占一格。 */
function UnassignedTile({ unassigned }: { unassigned: GridProps["unassigned"] }) {
  if (unassigned.count === 0) return null;
  return (
    <li className="flex flex-col">
      <BoxTile
        data={{ name: "未装盒", count: unassigned.count, preview: unassigned.preview }}
        href={boxHref(null)}
      />
    </li>
  );
}
