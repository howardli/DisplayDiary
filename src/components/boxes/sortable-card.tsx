"use client";

import type { ComponentProps, ReactNode } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "cn";
import { NativeSelect } from "@/components/ui/native-select";
import { DragHandle } from "./arrange-bits";
import type { MoveOption } from "./box-moves";

/** 整理时卡片下面那一行：一个“移到…”下拉框；能拖着排顺序的盒子还带一个手柄（见 DragHandle）。 */
function ArrangeControls({
  moveOptions,
  onMove,
  handle,
}: {
  moveOptions: MoveOption[];
  onMove: (target: string) => void;
  handle?: Omit<ComponentProps<typeof DragHandle>, "title">;
}) {
  return (
    <div className="mt-1.5 flex items-center gap-1.5">
      {handle && <DragHandle {...handle} title="按住拖动可以调整顺序" />}
      <NativeSelect
        aria-label="移到…"
        className="h-8 min-w-0 flex-1 rounded-full px-3 text-xs pointer-coarse:min-h-10"
        value=""
        onChange={(event) => {
          if (event.target.value) onMove(event.target.value);
        }}
      >
        <option value="">移到…</option>
        {moveOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** 整理时的卡片：按住手柄拖着调整顺序，也可以用“移到…”挪到别的盒子。 */
export function SortableCard({
  id,
  children,
  moveOptions,
  onMove,
}: {
  id: string;
  children: ReactNode;
  moveOptions: MoveOption[];
  onMove: (target: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id, data: { kind: "card" } });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex flex-col", isDragging && "opacity-30")}
    >
      {children}
      <ArrangeControls moveOptions={moveOptions} onMove={onMove} handle={{ attributes, listeners }} />
    </li>
  );
}

/** 不能拖着排顺序时的卡片（未装盒，或者按时间、名称自动排的盒子）：只有“移到…”。 */
export function MoveableCard({
  children,
  moveOptions,
  onMove,
}: {
  children: ReactNode;
  moveOptions: MoveOption[];
  onMove: (target: string) => void;
}) {
  return (
    <li className="flex flex-col">
      {children}
      <ArrangeControls moveOptions={moveOptions} onMove={onMove} />
    </li>
  );
}
