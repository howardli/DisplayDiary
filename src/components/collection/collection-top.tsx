// 首页、陈列架、盒子里搜索时顶上的那一行：标题在左边，搜索和筛选在右边（见 filter-bar.tsx）。
import type { ReactNode } from "react";
import { cn } from "cn";
import { pageTitleClass } from "@/components/shared/page-bits";

/**
 * 搜索和筛选那一行，标题在左边。电脑上标题看得见；手机上只留给读屏软件，
 * 顶上的“小物盒”已经说明了在哪儿，这一行只放搜东西的。
 */
export function CollectionTop({ title, toolbar }: { title: string; toolbar: ReactNode }) {
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <h1 className={cn(pageTitleClass, "max-sm:sr-only shrink-0")}>{title}</h1>
      {toolbar}
    </div>
  );
}
