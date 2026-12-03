"use client";

import type { ReactNode } from "react";
import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVerticalIcon } from "lucide-react";
import { cn } from "cn";
import { NativeSelect } from "@/components/item-form/fields";

export interface MoveOption {
  value: string;
  label: string;
}

interface DragHandle {
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners;
}

/**
 * 整理时卡片下面那一行：一个“移到…”下拉框；能拖着排顺序的盒子还带一个手柄。
 * 手柄只在按住它时才触发拖动，不影响页面上下滑动。
 */
function ArrangeControls({
  moveOptions,
  onMove,
  dragHandle,
}: {
  moveOptions: MoveOption[];
  onMove: (target: string) => void;
  dragHandle?: DragHandle;
}) {
  return (
    <div className="mt-1.5 flex items-center gap-1.5">
      {dragHandle && (
        // touch-none：手指按在手柄上拖动时，不让页面跟着滚动
        <button
          type="button"
          {...dragHandle.attributes}
          {...dragHandle.listeners}
          aria-label="拖动调整顺序"
          title="按住拖动可以调整顺序"
          className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-full bg-foreground/[0.06] text-muted-foreground outline-none transition-colors select-none hover:bg-foreground/[0.1] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing pointer-coarse:min-size-10"
        >
          <GripVerticalIcon className="size-4" />
        </button>
      )}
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
      <ArrangeControls
        moveOptions={moveOptions}
        onMove={onMove}
        dragHandle={{ attributes, listeners }}
      />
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
