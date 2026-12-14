"use client";

// 首页的格子（见 boxes-home.tsx）：顶层盒子按顺序排开，“未装盒”的那一格夹在里面，最后固定一格“新建盒子”。
// 平时只是列出来。整理时（arrange）盒子下面带着“移到…”、重命名、删除，按住整格盒子能拖着排先后（见 sortable-box-tile.tsx）。
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { DndContext, DragOverlay, closestCenter } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import { boxHref } from "@/lib/areas/links";
import { boxesGridClass } from "@/components/shared/page-bits";
import { DraggedTile } from "./arrange-bits";
import type { MoveOption } from "./box-moves";
import { BoxTile, NewBoxTile, type BoxTileData, type HomeBox } from "./box-tile";
import { SortableBoxTile } from "./sortable-box-tile";
import type { Sensors } from "./use-arranging";

interface GridProps {
  shown: HomeBox[];
  // 还没放进任何盒子的藏品
  unassigned: { count: number; preview: BoxTileData["preview"] };
  onNew: () => void;
}

/** 整理时要的那几样：盒子下面的“移到…”、重命名、删除，和拖着排先后用的。 */
interface ArrangeProps {
  sensors: Sensors;
  // 正拖着的那个盒子
  activeBox: HomeBox | undefined;
  overlayWidth: number | undefined;
  moveOptionsFor: (box: HomeBox) => MoveOption[];
  onMove: (boxId: string, choice: string) => void;
  onDragStart: (event: DragStartEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
  onDragCancel: () => void;
  onRename: (box: HomeBox) => void;
  onDelete: (box: HomeBox) => void;
}

// 整理时普通盒子底下多出一排操作按钮（移到…、重命名、删除，高度见 sortable-box-tile.tsx）；
// “未装盒”和“新建盒子”没有这排按钮，整理时用同样高的隐形占位补齐，整行盒子的底边才对齐
const arrangeFooterSpacerClass = "mt-1.5 h-8 shrink-0 pointer-coarse:h-11";

/**
 * 首页的格子。平时（arrange 为 null）只是列出来；整理时盒子下面带着“移到…”、重命名、删除，
 * 按住整格盒子能拖着排先后，拖起来的那个跟着手指走。
 */
export function HomeGrid({
  shown,
  unassigned,
  onNew,
  arrange,
}: GridProps & { arrange: ArrangeProps | null }) {
  const arranging = arrange !== null;
  const grid = (
    <ul className={boxesGridClass}>
      {shown.map((box) =>
        arrange ? (
          <SortableBoxTile
            key={box.id}
            box={box}
            moveOptions={arrange.moveOptionsFor(box)}
            onMove={(choice) => arrange.onMove(box.id, choice)}
            onRename={() => arrange.onRename(box)}
            onDelete={() => arrange.onDelete(box)}
          />
        ) : (
          <li key={box.id} className="flex flex-col">
            <BoxTile data={box} href={boxHref(box.id)} />
          </li>
        ),
      )}
      <UnassignedTile unassigned={unassigned} arranging={arranging} />
      <li className="flex flex-col">
        <NewBoxTile onClick={onNew} />
        {arranging && <div aria-hidden="true" className={arrangeFooterSpacerClass} />}
      </li>
    </ul>
  );
  if (!arrange) return grid;

  return (
    <DndContext
      sensors={arrange.sensors}
      collisionDetection={closestCenter}
      onDragStart={arrange.onDragStart}
      onDragEnd={arrange.onDragEnd}
      onDragCancel={arrange.onDragCancel}
    >
      <SortableContext items={shown.map((box) => box.id)} strategy={rectSortingStrategy}>
        {grid}
      </SortableContext>
      <DragOverlay dropAnimation={{ duration: 160 }}>
        {arrange.activeBox && (
          <DraggedTile width={arrange.overlayWidth}>
            <BoxTile data={arrange.activeBox} href={boxHref(arrange.activeBox.id)} />
          </DraggedTile>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/** “未装盒”的那一格。没有还没装盒的藏品就不占一格。 */
function UnassignedTile({
  unassigned,
  arranging,
}: {
  unassigned: GridProps["unassigned"];
  arranging: boolean;
}) {
  if (unassigned.count === 0) return null;
  return (
    <li className="flex flex-col">
      <div className="flex grow flex-col">
        <BoxTile
          data={{ name: "未装盒", count: unassigned.count, preview: unassigned.preview }}
          href={boxHref(null)}
        />
      </div>
      {arranging && <div aria-hidden="true" className={arrangeFooterSpacerClass} />}
    </li>
  );
}
