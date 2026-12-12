"use client";

// 整理时的一格盒子（首页 home-box-grid.tsx 与盒内子盒子 child-boxes-section.tsx 共用）：
// 按住整格盒子拖着排同级先后，盒子下面是“移到…”（跨层移进别的盒子或回首页）、重命名、删除。
import { PencilIcon, Trash2Icon } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "cn";
import { boxHref } from "@/lib/areas/links";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { dragSurfaceClass } from "./arrange-bits";
import type { MoveOption } from "./box-moves";
import { BoxTile, type HomeBox } from "./box-tile";

/**
 * 整理时的一格盒子：按住整格盒子拖着排先后（鼠标按住就拖，手指长按才拖，见 use-arranging.ts），
 * 下面是“移到…”、重命名、删除。排先后只有拖着排这一条路，没有上移、下移。
 * 盒子本身还是链接：不拖、只是点一下，照样点进这个盒子。拖过之后拖动库会把那一下点击吞掉，不会误点进去。
 */
export function SortableBoxTile({
  box,
  moveOptions = [],
  onMove,
  onRename,
  onDelete,
}: {
  box: HomeBox;
  moveOptions?: MoveOption[];
  onMove?: (choice: string) => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: box.id });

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
      {/* 触屏上按钮之间隔开一点，手指才点得准 */}
      <div className="mt-1.5 flex items-center justify-center gap-0.5 pointer-coarse:gap-2">
        {moveOptions.length > 0 && onMove && (
          <NativeSelect
            quiet
            aria-label="移到…"
            className="h-8 w-21 rounded-full pr-7 pl-2.5 text-xs md:text-[13px] pointer-coarse:min-h-10"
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
        )}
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
