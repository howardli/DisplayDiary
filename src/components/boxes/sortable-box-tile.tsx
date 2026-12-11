"use client";

// 整理首页时的一格盒子（见 home-box-grid.tsx）：按住整格盒子拖着排先后，盒子下面有一行管理的按钮。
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
import { dragSurfaceClass } from "./arrange-bits";
import { BoxTile, type HomeBox } from "./box-tile";

/**
 * 整理时的一格盒子：按住整格盒子拖着排先后（鼠标按住就拖，手指长按才拖，见 use-arranging.ts），
 * 下面是上移、下移、重命名、删除。
 * 盒子本身还是链接：不拖、只是点一下，照样点进这个盒子。拖过之后拖动库会把那一下点击吞掉，不会误点进去。
 */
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
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: box.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex flex-col", isDragging && "opacity-30")}
    >
      {/* grow：格子被同一行的盒子撑高时，这一层跟着撑高，里面的盒子才和别的格子一样高 */}
      <div
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        className={cn(dragSurfaceClass, "flex grow flex-col")}
      >
        <BoxTile data={box} href={boxHref(box.id)} />
      </div>
      {/* 手机上每个按钮都要够大才点得中，一格放不下一行四个：收在中间，排成紧凑的两行 */}
      <div className="mt-1.5 flex flex-wrap items-center justify-center gap-0.5 pointer-coarse:mx-auto pointer-coarse:grid pointer-coarse:w-30 pointer-coarse:grid-cols-2 pointer-coarse:justify-items-center pointer-coarse:gap-y-0.5">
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
