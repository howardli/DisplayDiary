"use client";

// 整理首页时的一格盒子（见 home-box-grid.tsx）：盒子下面有一行手柄和管理按钮，按住手柄能拖着排先后。
import {
  ChevronDownIcon,
  ChevronUpIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "cn";
import { boxHref } from "@/lib/areas/links";
import { Button } from "@/components/ui/button";
import { DragHandle } from "./arrange-bits";
import { BoxTile, type HomeBox } from "./box-tile";

/** 整理时的一格盒子：盒子下面有一行手柄和管理按钮，按住手柄能拖着排先后。 */
export function SortableBoxTile({
  box,
  isFirst,
  isLast,
  onShift,
  onRename,
  onDelete,
}: {
  box: HomeBox;
  isFirst: boolean;
  isLast: boolean;
  onShift: (direction: -1 | 1) => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: box.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex flex-col", isDragging && "opacity-30")}
    >
      <BoxTile data={box} href={boxHref(box.id)} />
      <div className="mt-1.5 flex flex-wrap items-center gap-0.5">
        <DragHandle attributes={attributes} listeners={listeners} title="按住拖动可以排盒子的先后" />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="上移"
          title="上移"
          disabled={isFirst}
          onClick={() => onShift(-1)}
        >
          <ChevronUpIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="下移"
          title="下移"
          disabled={isLast}
          onClick={() => onShift(1)}
        >
          <ChevronDownIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="重命名" title="重命名" onClick={onRename}>
          <PencilIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="删除"
          title="删除"
          className="text-destructive"
          onClick={onDelete}
        >
          <Trash2Icon />
        </Button>
      </div>
    </li>
  );
}
