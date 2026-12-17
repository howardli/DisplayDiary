import { Suspense, type CSSProperties, type ReactNode } from "react";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_SLOT, planRow } from "@/lib/images/layout";
import { buildUrl, type SearchParams } from "@/lib/core/url";
import { TileGrid } from "./card-layouts";
import { Arriving } from "./arriving";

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

/**
 * 每一页的内容都放在它里面。还在读取时先显示占位（fallback），内容到了换上去的那一下，新内容从下面轻轻浮上来
 * （globals.css 里 .arrival 那段动画），比一闪换成另一个样子顺眼。各页 page.tsx 都用它，
 * 读登录状态（requestSpace）和读数据的代码照旧放在它里面。表头里读邮箱的那一小块不用它：表头不该动。
 *
 * 外面那一层（arriving.tsx）包在 Suspense 外面，动画加在换上来的 main 上，所以每一页交给它的内容要以 main 打头。
 * 浮上来这一下是普通的 CSS 动画，不用浏览器的页面过渡（ViewTransition）：过渡在跑的那半秒钟里页面点不动，
 * 内容刚出来就点的人白点一下。
 */
export function PageContent({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  return (
    <Arriving>
      <Suspense fallback={fallback}>{children}</Suspense>
    </Arriving>
  );
}

/** 只有几句话的页面（出错了、没找到）用的外框。 */
export const messageShellClass =
  "mx-auto flex w-full max-w-lg flex-col items-start gap-3 px-4 py-16";

/** 页面标题的字：各页的 h1 都用它，外面再按各处的需要添（截断、只在手机上藏起来这些）。 */
const pageTitleClass =
  "font-serif text-2xl leading-tight font-medium tracking-wide sm:text-[1.75rem]";

/** 一件藏品自己的那一页，标题是主角，再大一号。 */
const pageTitleLargeClass =
  "font-serif text-[1.75rem] leading-tight font-medium tracking-wide sm:text-4xl";

/**
 * 搜索和筛选那一行，标题在左边。首页、陈列架、盒子里搜索时都用（搜索那一行见 collection/filter-bar.tsx）。
 * 电脑上标题看得见；手机上只留给读屏软件，顶上的“小物盒”已经说明了在哪儿，这一行只放搜东西的。
 * children 排在最后，比如首页的“整理”。
 */
export function CollectionTop({
  title,
  toolbar,
  children,
}: {
  title: string;
  toolbar: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <h1 className={cn(pageTitleClass, "max-sm:sr-only shrink-0")}>{title}</h1>
      {toolbar}
      {children}
    </div>
  );
}

// 首页盒子的格子：手机上两列，电脑上三到四列。加载时的占位（下面的 BoxesSkeleton）和真的格子（boxes/home-box-grid.tsx）都用它
export const boxesGridClass = "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4";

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
  // 按六个最常见的 3:4 栏位来占位：排法和真的一样（TileGrid），内容到了高度不会差太远
  const plan = planRow(Array.from({ length: 6 }, () => ({ slot: DEFAULT_SLOT })));
  return (
    <div className={pageShellClass} aria-busy="true">
      <ToolbarSkeleton />
      <TileGrid plan={plan}>
        {Array.from({ length: 6 }, (_, index) => (
          // 和真卡片一样宽、同样的两行文字节奏（标题 + 信息行）
          <li
            key={index}
            style={{ "--slot": plan.ratio } as CSSProperties}
            className="flex w-[calc(var(--h)*var(--slot))] flex-col"
          >
            <Skeleton className="h-(--h) w-full rounded-2xl" />
            <Skeleton className="mt-2.5 h-5 w-3/4" />
            <Skeleton className="mt-1 h-5 w-1/2" />
          </li>
        ))}
      </TileGrid>
    </div>
  );
}

/** 首页的盒子还在读取时显示的占位：搜索和筛选一行，然后是几格空盒子。高度和真的盒子卡片一样。 */
export function BoxesSkeleton() {
  return (
    <div className={pageShellClass} aria-busy="true">
      <ToolbarSkeleton />
      <div className={boxesGridClass}>
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-34 rounded-3xl sm:h-43" />
        ))}
      </div>
    </div>
  );
}

/**
 * 表单页的内容还在读取时显示的占位块：标题，一张卡片那么大的一块（作品卡或者大输入框），下面两矮一长条
 * （照片、备注、“更多信息”），和真的表单一个版式，内容到了不会跳。
 */
export function FormSkeleton() {
  return (
    <div
      className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-8 sm:px-6"
      aria-busy="true"
    >
      <Skeleton className="h-8 w-40 rounded-lg" />
      <Skeleton className="h-44 w-full rounded-3xl" />
      <Skeleton className="h-20 w-40 rounded-2xl" />
      <Skeleton className="h-20 w-full rounded-2xl" />
      <Skeleton className="h-10 w-full rounded-2xl" />
    </div>
  );
}

/** 页头那一行：标题在左，操作在右；放不下时操作整组换到标题下面。PageHeading 自己用，盒子页要把操作分开排时也用它（见 boxes/box-page.tsx）。 */
export const headingRowClass = "flex flex-wrap items-end justify-between gap-x-3 gap-y-3 sm:gap-x-6";

// 返回的箭头。按得到的地方比看上去大一圈
const backLinkClass =
  "-ml-2 shrink-0 rounded-full p-2 text-muted-foreground outline-none transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * 页面顶上的返回、标题和操作按钮。kicker 是标题上面的一行小字，比如藏品的类别；breadcrumb 是层级路径；subtitle 是标题下面的一行小字。
 * size 是 large 时这一页就是在看这一样东西（藏品的详情页）：标题大一号、自己占满一行，再长也只是换行，不截断；
 * 返回和 kicker 并成标题上面的一行，操作排在标题下面，标题长短都不挪地方。
 */
export function PageHeading({
  title,
  backHref,
  kicker,
  breadcrumb,
  subtitle,
  size = "default",
  className,
  children,
}: {
  title: string;
  backHref?: string;
  kicker?: React.ReactNode;
  breadcrumb?: React.ReactNode;
  subtitle?: React.ReactNode;
  // large：这一页就是在看这一样东西（藏品的详情页），标题写大一号
  size?: "default" | "large";
  className?: string;
  children?: React.ReactNode;
}) {
  const large = size === "large";
  const hasAbove = Boolean(kicker || breadcrumb);
  return (
    <div className={cn(headingRowClass, large && "flex-col items-stretch", className)}>
      <div className="flex min-w-0 items-start gap-2">
        {backHref && !large && (
          <Link
            href={backHref}
            aria-label="返回"
            className={cn(
              backLinkClass,
              // 标题上面有小字或面包屑时，箭头对齐到标题那一行
              hasAbove ? "mt-[1.625rem]" : "mt-0.5 self-start",
            )}
          >
            <ArrowLeftIcon className="size-4" />
          </Link>
        )}
        <div className="min-w-0 flex-1">
          {breadcrumb && (
            <nav
              aria-label="盒子路径"
              className="mb-1.5 flex flex-wrap items-center gap-1 text-xs leading-snug text-muted-foreground"
            >
              {breadcrumb}
            </nav>
          )}
          {large ? (
            <>
              {backHref || kicker ? (
                <div className="mb-3 flex items-center gap-3">
                  {backHref && (
                    <Link href={backHref} aria-label="返回" className={backLinkClass}>
                      <ArrowLeftIcon className="size-4" />
                    </Link>
                  )}
                  {kicker && <p className="label-caps">{kicker}</p>}
                </div>
              ) : null}
              <h1 className={cn(pageTitleLargeClass, "text-balance break-words")}>{title}</h1>
              {subtitle && (
                <p className="mt-2 text-sm leading-relaxed break-words text-muted-foreground">{subtitle}</p>
              )}
            </>
          ) : (
            <>
              {kicker && <p className="label-caps mb-2">{kicker}</p>}
              <h1 className={cn(pageTitleClass, "truncate")}>{title}</h1>
              {subtitle && <p className="mt-1 truncate text-sm text-muted-foreground">{subtitle}</p>}
            </>
          )}
        </div>
      </div>
      {children && (
        <div className={cn("flex flex-wrap items-center gap-1.5", large && "mt-5")}>{children}</div>
      )}
    </div>
  );
}
