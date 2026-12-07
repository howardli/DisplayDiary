import type { CSSProperties } from "react";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { Skeleton } from "@/components/ui/skeleton";
import { ROW_CLASS, SLOT, planRow } from "@/lib/images/layout";
import { buildUrl, type SearchParams } from "@/lib/items/filters";

export function Pagination({
  basePath,
  params,
  page,
  pageCount,
}: {
  basePath: string;
  params: SearchParams;
  page: number;
  pageCount: number;
}) {
  if (pageCount <= 1) return null;

  const linkClass =
    "rounded-full px-3 py-1.5 text-sm outline-none transition-colors hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50";
  const mutedClass = "px-3 py-1.5 text-sm text-muted-foreground";

  return (
    <nav aria-label="分页" className="flex items-center justify-center gap-2">
      {page > 1 ? (
        <Link href={buildUrl(basePath, { ...params, page: page - 1 })} className={linkClass}>
          上一页
        </Link>
      ) : (
        <span className={mutedClass}>上一页</span>
      )}
      <span className="px-2 text-sm text-muted-foreground">
        第 {page} / {pageCount} 页
      </span>
      {page < pageCount ? (
        <Link href={buildUrl(basePath, { ...params, page: page + 1 })} className={linkClass}>
          下一页
        </Link>
      ) : (
        <span className={mutedClass}>下一页</span>
      )}
    </nav>
  );
}

/** 首页那一栏内容的外框。真正的页面和加载时的占位都用它，免得内容到了版式跳一下。 */
export const pageShellClass =
  "mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-4 pb-12 sm:gap-8 sm:px-6 sm:py-8 lg:px-8";

/** 只有几句话的页面（出错了、没找到）用的外框。 */
export const messageShellClass =
  "mx-auto flex w-full max-w-lg flex-col items-start gap-3 px-4 py-16";

/** 页面标题的字：各页的 h1 都用它，外面再按各处的需要添（截断、只在手机上藏起来这些）。 */
export const pageTitleClass =
  "font-serif text-2xl leading-tight font-medium tracking-wide sm:text-[1.75rem]";

/** 搜索和筛选那一行的占位：一个搜索框、一个筛选按钮，电脑上前面还有标题。 */
function ToolbarSkeleton() {
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <Skeleton className="hidden h-8 w-32 rounded-lg sm:block" />
      <Skeleton className="h-10 min-w-0 flex-1 rounded-full sm:max-w-xs pointer-coarse:h-11" />
      <Skeleton className="h-9 w-20 rounded-full pointer-coarse:h-11" />
    </div>
  );
}

/** 列表（陈列架、搜索结果、盒子里的东西）还在读取时显示的占位格子。版式：搜索和筛选一行，然后是卡片。 */
export function ListSkeleton() {
  // 按六个最常见的 3:4 栏位来占位：和真的一样按这一行的宽度定高度，内容到了高度不会差太远
  const plan = planRow(Array.from({ length: 6 }, () => ({ slot: SLOT.default })));
  return (
    <div className={pageShellClass} aria-busy="true">
      <ToolbarSkeleton />
      <div className="@container">
        <ul
          className={cn("cover-row flex flex-wrap gap-x-(--gap) gap-y-7", ROW_CLASS)}
          style={{ "--n": plan.n, "--units": plan.units } as CSSProperties}
        >
          {Array.from({ length: 6 }, (_, index) => (
            // 和真卡片一样宽
            <li
              key={index}
              style={{ "--slot": plan.ratio } as CSSProperties}
              className="flex w-[calc(var(--h)*var(--slot))] flex-col gap-2.5"
            >
              <Skeleton className="h-(--h) w-full rounded-2xl" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** 首页的盒子还在读取时显示的占位：搜索和筛选一行，然后是几格空盒子。高度和真的盒子卡片一样。 */
export function BoxesSkeleton() {
  return (
    <div className={pageShellClass} aria-busy="true">
      <ToolbarSkeleton />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-34 rounded-3xl sm:h-43" />
        ))}
      </div>
    </div>
  );
}

/** 表单页的内容还在读取时显示的占位块。 */
export function FormSkeleton() {
  return (
    <div
      className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6"
      aria-busy="true"
    >
      <Skeleton className="h-8 w-40 rounded-lg" />
      <Skeleton className="h-36 w-full rounded-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

/** 页面顶上的返回、标题和操作按钮。kicker 是标题上面的一行小字，比如藏品的类别；subtitle 是标题下面的一行小字，比如作品的别名。 */
export function PageHeading({
  title,
  backHref,
  kicker,
  subtitle,
  children,
}: {
  title: string;
  backHref?: string;
  kicker?: React.ReactNode;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 items-start gap-2">
        {backHref && (
          <Link
            href={backHref}
            aria-label="返回"
            className={cn(
              "-ml-2 shrink-0 rounded-full p-2 text-muted-foreground outline-none transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
              // 标题上面有小字时，箭头对齐到标题那一行
              kicker ? "mt-[1.625rem]" : "mt-0.5 self-start",
            )}
          >
            <ArrowLeftIcon className="size-4" />
          </Link>
        )}
        <div className="min-w-0">
          {kicker && <p className="label-caps mb-2">{kicker}</p>}
          <h1 className={cn(pageTitleClass, "truncate")}>{title}</h1>
          {subtitle && <p className="mt-1 truncate text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-1.5">{children}</div>}
    </div>
  );
}
