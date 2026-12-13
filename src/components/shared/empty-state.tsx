// 一块地方还没有东西时显示的说明：一枚金色的记号、一句标题、几句说明，可以带一个按钮。
// 首页还没有盒子（boxes/boxes-home.tsx）、陈列架和搜索结果里一件都没有（collection/item-card.tsx）、
// 盒子还是空的（boxes/box-content.tsx）都用它，所以放在共用的小件里：空着的时候也是好好画过的。
import type { ReactNode } from "react";
import { BoxIcon } from "lucide-react";

/**
 * icon 默认是一只盒子。这里不放“录入”之类的入口：录入只能在盒子里进行，入口在各处的页头上，
 * 空着时只带人回该去的地方。
 */
export function EmptyState({
  icon,
  title,
  children,
  action,
  compact = false,
}: {
  icon?: ReactNode;
  title: string;
  // 标题下面再交代的几句。一句话就说完了的（“没有还没装盒的藏品”）不用给
  children?: ReactNode;
  action?: ReactNode;
  // compact：夹在页面中间的一块（盒子里的藏品区），上下留得少一点
  compact?: boolean;
}) {
  return (
    <div className="flex flex-col items-center rounded-3xl bg-foreground/[0.03] px-6 text-center ring-1 ring-foreground/[0.04] inset-shadow-[0_1px_0_var(--rim)]">
      <div className={compact ? "flex flex-col items-center gap-3 py-10" : "flex flex-col items-center gap-4 py-16"}>
        <span
          aria-hidden="true"
          className="grid size-12 shrink-0 place-items-center rounded-full bg-card text-gold shadow-sm ring-1 ring-border/70 inset-shadow-[0_1px_0_var(--rim)]"
        >
          {icon ?? <BoxIcon className="size-5" />}
        </span>
        <p className="font-serif text-2xl leading-tight font-medium tracking-wide">{title}</p>
        {children && (
          <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{children}</p>
        )}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}
