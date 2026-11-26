"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  LayoutGridIcon,
  Loader2Icon,
  Rows3Icon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import {
  CATEGORY_LIST,
  FORMAT_LABELS,
  filterableFields,
  getCategory,
  type Format,
} from "@/lib/categories/registry";
import { buildUrl, changeUrl, type SearchParams } from "@/lib/items/filters";
import { SORT_LABELS, type ItemFilters } from "@/lib/items/types";
import { NativeSelect } from "@/components/item-form/fields";

type Patch = Record<string, string | number | null>;

interface FilterBarProps {
  // 当前是哪个视图。切换到另一个视图时带上同样的筛选条件
  view: "grid" | "shelf";
  filters: ItemFilters;
  total: number;
}

/**
 * 搜索和筛选。条件都记在网址上，改了条件就跳到新的网址，
 * 结果由服务器重新渲染，所以刷新和分享链接都能看到同样的内容。
 */
export function FilterBar({ view, filters, total }: FilterBarProps) {
  const router = useRouter();
  const path = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState(filters.q ?? "");

  const params: SearchParams = Object.fromEntries(searchParams.entries());
  const category = getCategory(filters.category);

  const go = (patch: Patch, options?: { dropAttributeFilters?: boolean }) =>
    startTransition(() => {
      router.push(changeUrl(path, params, patch, options));
    });

  // 停下来 300 毫秒没有再输入才去搜索
  useEffect(() => {
    if (search.trim() === (filters.q ?? "")) return;
    const timer = setTimeout(() => {
      startTransition(() => {
        router.push(changeUrl(path, params, { q: search.trim() || null, page: null }));
      });
    }, 300);
    return () => clearTimeout(timer);
    // params 每次渲染都是新对象，所以不放进依赖里，这里只需要跟着输入的内容走
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, filters.q, path, router]);

  // 别处改了筛选条件，比如按了浏览器的后退，输入框跟着同步。
  // 这是 React 文档里推荐的“根据上一次渲染的结果调整状态”的写法。
  const [syncedQuery, setSyncedQuery] = useState(filters.q);
  if (filters.q !== syncedQuery) {
    setSyncedQuery(filters.q);
    setSearch(filters.q ?? "");
  }

  const filtered =
    Boolean(filters.q) ||
    Boolean(filters.category) ||
    Boolean(filters.format) ||
    filters.attributes.length > 0;
  const showFormat = !category || category.hasFormat;
  const fields = category ? filterableFields(category, filters.format) : [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            role="searchbox"
            aria-label="搜索"
            placeholder="搜索标题"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-9 w-full rounded-lg border border-input bg-transparent pr-8 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          />
          {pending ? (
            <Loader2Icon className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : search !== "" ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setSearch("")}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-4" />
            </button>
          ) : null}
        </div>

        <NativeSelect
          aria-label="类别"
          className="w-32"
          value={filters.category ?? ""}
          onChange={(event) =>
            go(
              { category: event.target.value || null, page: null },
              { dropAttributeFilters: true },
            )
          }
        >
          <option value="">全部类别</option>
          {CATEGORY_LIST.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </NativeSelect>

        <NativeSelect
          aria-label="排序"
          className="w-28"
          value={filters.sort}
          onChange={(event) => go({ sort: event.target.value, page: null })}
        >
          {Object.entries(SORT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>

        <div
          role="group"
          aria-label="视图"
          className="inline-flex h-9 items-center rounded-lg border border-input p-0.5 dark:bg-input/30"
        >
          {(
            [
              { id: "grid", href: "/", label: "网格", icon: LayoutGridIcon },
              { id: "shelf", href: "/shelf", label: "陈列架", icon: Rows3Icon },
            ] as const
          ).map(({ id, href, label, icon: Icon }) => (
            <Link
              key={id}
              href={buildUrl(href, params)}
              aria-label={label}
              aria-current={view === id ? "page" : undefined}
              title={label}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                view === id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              <span className="hidden md:inline">{label}</span>
            </Link>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">共 {total} 件</span>

        {showFormat && (
          <>
            <span className="text-muted-foreground/50" aria-hidden="true">
              ·
            </span>
            <div role="group" aria-label="形态" className="inline-flex gap-1">
              {(["", "physical", "digital"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={(filters.format ?? "") === value}
                  onClick={() => go({ format: value || null, page: null })}
                  className={cn(
                    "h-7 rounded-full px-3 text-xs outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                    (filters.format ?? "") === value
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  {value === "" ? "全部形态" : FORMAT_LABELS[value as Format]}
                </button>
              ))}
            </div>
          </>
        )}

        {fields.map(({ layer, field }) => {
          const key = `${layer}.${field.key}`;
          return (
            <NativeSelect
              key={key}
              aria-label={field.label}
              className="h-7 w-auto min-w-28 text-xs"
              value={params[key] ?? ""}
              onChange={(event) => go({ [key]: event.target.value || null, page: null })}
            >
              <option value="">{field.label}：全部</option>
              {field.options?.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          );
        })}

        {filtered && (
          <>
            <span className="text-muted-foreground/50" aria-hidden="true">
              ·
            </span>
            <Link
              href={buildUrl(path, {})}
              className="rounded-full px-2 text-xs text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              清除筛选
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
