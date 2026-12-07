"use client";

// 整理时共用的三样小件（见 boxes-home.tsx、box-page.tsx）：吸在表头下面的那一栏，“整理 / 完成整理”那个按钮，
// 拖起来的那一项跟着手指走的样子。
import type { ReactNode } from "react";
import { CheckIcon, SlidersHorizontalIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

// 整理时顶上那一栏吸在表头下面：铺满整个宽度，格子从它下面滑过时隔着半透明的底色和虚化。
// 页面顶上本来就留着一段空白（pageShellClass 的上边距），这一栏把它也盖住，内容不会从那条缝里露出来
const stickyBarClass =
  "sticky top-16 z-20 -mx-4 -mt-4 border-b border-border/70 bg-background/85 px-4 pt-4 pb-2 backdrop-blur-md sm:-mx-6 sm:-mt-8 sm:px-6 sm:pt-8 lg:-mx-8 lg:px-8";

/** 整理时顶上那一栏：整理中吸在表头下面（见 stickyBarClass），平时就是普通的一行。 */
export function ArrangeBar({
  active,
  className,
  children,
}: {
  active: boolean;
  className?: string;
  children: ReactNode;
}) {
  return <div className={cn(className, active && stickyBarClass)}>{children}</div>;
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
}: {
  active: boolean;
  saving: boolean;
  onStart: () => void;
  onStop: () => void;
}) {
  if (!active) {
    return (
      <Button variant="ghost" onClick={onStart}>
        <SlidersHorizontalIcon />
        整理
      </Button>
    );
  }
  return (
    <Button disabled={saving} onClick={onStop}>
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
