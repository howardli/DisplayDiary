import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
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
    "rounded-lg px-3 py-1.5 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50";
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

/** 内容还在读取时显示的占位格子。 */
export function ListSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6" aria-busy="true">
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 min-w-48 flex-1" />
        <Skeleton className="h-9 w-32" />
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-9 w-20" />
      </div>
      <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
        {Array.from({ length: 14 }, (_, index) => (
          <div key={index} className="flex flex-col gap-2">
            <Skeleton className="aspect-[3/4] w-full rounded-lg" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 表单页的内容还在读取时显示的占位块。 */
export function FormSkeleton() {
  return (
    <div
      className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6"
      aria-busy="true"
    >
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-36 w-full rounded-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

/** 页面顶上的返回、标题和操作按钮。 */
export function PageHeading({
  title,
  backHref,
  children,
}: {
  title: string;
  backHref?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {backHref && (
          <Link
            href={backHref}
            aria-label="返回"
            className="rounded-lg px-2 py-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            ←
          </Link>
        )}
        <h1 className="truncate text-xl font-semibold">{title}</h1>
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </div>
  );
}
