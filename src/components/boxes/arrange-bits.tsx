"use client";

// 整理时共用的几样小件（见 boxes-home.tsx、box-page.tsx）：吸在表头下面的那一栏，“整理 / 完成整理”那个按钮，
// 整张卡片当把手时要的样子（dragSurfaceClass），拖起来的那一项跟着手指走的样子。
import type { ReactNode } from "react";
import { CheckIcon, SlidersHorizontalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

// 整理时顶上那一栏吸在表头下面：铺满整个屏幕的宽度（窄屏、宽屏都是），格子从它下面滑过时隔着半透明的底色和虚化。
// 左右各伸出去 (50vw - 50%)：是这一栏到屏幕两边的距离，再用同样的数字做留白，里面的内容还留在原处。
// 屏幕比内容的最大宽度宽时，两边露出来的底色要是只到内容的边上，会看得出一个比屏幕窄的方块。
// 页面顶上本来就留着一段空白（pageShellClass 的上边距），这一栏把它也盖住，内容不会从那条缝里露出来。
// 有滚动条时 50vw 连滚动条一起算，这一栏会比屏幕宽出小半个滚动条，由外面一层裁掉（见 src/app/(app)/layout.tsx）
const stickyBarClass =
  "sticky top-16 z-20 -mx-[calc(50vw_-_50%)] -mt-4 border-b border-border/70 bg-background/85 px-[calc(50vw_-_50%)] pt-4 pb-2 backdrop-blur-md sm:-mt-8 sm:pt-8";

/**
 * 整张卡片（首页的一格盒子）当把手：按住它就能拖着排顺序，不用去捏卡片下面的小图标。
 * 包着卡片的那一层用这个样子（见 sortable-card.tsx、sortable-box-tile.tsx）。
 * - 鼠标指上去是“抓”的指针。卡片本身是链接，指到它上面原本是点开的手型，所以里面的链接也换成“抓”。
 * - touch-manipulation：手指按上去就滑动时，页面照常滚动；按住不动才是拖（什么时候算拖见 use-arranging.ts）。
 *   不能写 touch-none，那样手指按在卡片上就滚不了页面，一屏几乎全是卡片。
 * - 长按不选字、不弹菜单：不然手机上长按会弹出“打开链接 / 存储图片”，或者拖出一块选中的字，拖动就断了。
 */
export const dragSurfaceClass =
  "cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] [&>a]:cursor-grab active:cursor-grabbing rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** 整理时顶上那一栏：整理中吸在表头下面（见 stickyBarClass），平时就是普通的一行。 */
export function ArrangeBar({ active, children }: { active: boolean; children: ReactNode }) {
  return <div className={active ? stickyBarClass : undefined}>{children}</div>;
}

/**
 * “整理”：点一下进入整理。整理时它是“完成整理”，还有改动没存完（saving）时先不能点，
 * 否则会先闪回旧的顺序。
 */
export function ArrangeButton({
  active,
  saving,
  onStart,
  onStop,
  className,
}: {
  active: boolean;
  saving: boolean;
  onStart: () => void;
  onStop: () => void;
  className?: string;
}) {
  if (!active) {
    return (
      <Button variant="ghost" onClick={onStart} className={className}>
        <SlidersHorizontalIcon />
        整理
      </Button>
    );
  }
  return (
    <Button disabled={saving} onClick={onStop} className={className}>
      <CheckIcon />
      {saving ? "正在保存…" : "完成整理"}
    </Button>
  );
}

/** 拖起来的那一项跟着手指走的样子：和原来的格子一样宽，歪一点，像拿在手里。 */
export function DraggedTile({ width, children }: { width: number | undefined; children: ReactNode }) {
  return (
    <div
      style={{ width }}
      className="rotate-1 rounded-3xl bg-background/85 p-1.5 shadow-2xl ring-1 ring-gold/60 backdrop-blur-sm"
    >
      {children}
    </div>
  );
}
