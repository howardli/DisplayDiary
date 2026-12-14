"use client";

// 整理时盒子里的卡片（见 box-content.tsx）：整张卡片就是把手，按住它拖着排顺序（sortable-card）；
// 不能拖着排的（未装盒）只有卡片下面的“移到…”（MoveableCard）。
import type { ReactNode } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "cn";
import { NativeSelect } from "@/components/ui/native-select";
import { dragSurfaceClass } from "./arrange-bits";
import type { MoveOption } from "./box-moves";

/** 整理时卡片下面那一行：只有一个小小的“移到…”，看起来是一行淡淡的字，点开才选。 */
function MoveTo({
  moveOptions,
  onMove,
}: {
  moveOptions: MoveOption[];
  onMove: (target: string) => void;
}) {
  // 外面套一层 flex：下拉框的那一层 div 才会缩到和下拉框一样宽，小箭头紧挨着“移到…”，而不是被撑到卡片的另一头。
  // 下拉框的宽度要定死：浏览器按它里面最长的那一项算宽度（“移到「某某盒子」”可以很长），不定死会把卡片撑宽。
  // 整个往左挪一点（-ml），抵掉它自己的左留白，“移到…”这几个字和上面的标题左边对齐
  return (
    <div className="mt-auto flex pt-1.5">
      <NativeSelect
        quiet
        aria-label="移到…"
        className="-ml-2.5 h-8 w-22 rounded-full pr-8 pl-2.5 text-xs md:text-[13px] pointer-coarse:min-h-10"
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

/**
 * 整理时的卡片：按住整张卡片拖着调整顺序（鼠标按住就拖，手指长按才拖，见 use-arranging.ts），
 * 也可以用“移到…”挪到别的盒子。
 * 卡片本身还是链接：不拖、只是点一下，照样点开详情。拖过之后拖动库会把那一下点击吞掉，不会误点进去。
 */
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
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id, data: { kind: "card" } });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex flex-col", isDragging && "opacity-30")}
    >
      <div ref={setActivatorNodeRef} {...attributes} {...listeners} className={cn(dragSurfaceClass, "grow")}>
        {children}
      </div>
      <MoveTo moveOptions={moveOptions} onMove={onMove} />
    </li>
  );
}

/** 不能拖着排顺序时的卡片（未装盒）：只有“移到…”。 */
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
      <MoveTo moveOptions={moveOptions} onMove={onMove} />
    </li>
  );
}
