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
import type { CategoryInfo } from "@/lib/categories/model";
import {
  FORMAT_LABELS,
  filterableFields,
  getTemplate,
  type Format,
} from "@/lib/categories/registry";
import { buildUrl, changeUrl, type SearchParams } from "@/lib/items/filters";
import { SORT_LABELS, type ItemFilters } from "@/lib/items/types";
import type { UsedTag } from "@/lib/tags/queries";
import { NativeSelect } from "@/components/item-form/fields";

type Patch = Record<string, string | number | null>;

interface FilterBarProps {
  // 当前是哪个视图。切换到另一个视图时带上同样的筛选条件
  view: "grid" | "shelf";
  filters: ItemFilters;
  total: number;
  // 这个空间能用的类别和正在用的标签
  categories: Pick<CategoryInfo, "id" | "name">[];
  tags: UsedTag[];
}

/**
 * 搜索和筛选。条件都记在网址上，改了条件就跳到新的网址，
 * 结果由服务器重新渲染，所以刷新和分享链接都能看到同样的内容。
 */
export function FilterBar({ view, filters, total, categories, tags }: FilterBarProps) {
  const router = useRouter();
  const path = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState(filters.q ?? "");

  const params: SearchParams = Object.fromEntries(searchParams.entries());
  // 类别相关的筛选按它用的字段模板来显示
  const template = filters.template ? getTemplate(filters.template) : undefined;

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
    Boolean(filters.tag) ||
    Boolean(filters.format) ||
    filters.attributes.length > 0;
  const showFormat = !filters.category || template?.hasFormat;
  const fields = template ? filterableFields(template, filters.format) : [];
  // 选中的标签已经没有藏品在用了，比如刚才删掉了一件，也给它留一个选项
  const missingTag =
    filters.tag && !tags.some((tag) => tag.name === filters.tag) ? filters.tag : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-auto sm:max-w-sm sm:flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            role="searchbox"
            aria-label="搜索"
            placeholder="搜索标题"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-10 w-full rounded-full bg-foreground/[0.05] pr-10 pl-10 text-base outline-none transition-[box-shadow,background-color] placeholder:text-muted-foreground/80 focus-visible:bg-foreground/[0.07] focus-visible:ring-3 focus-visible:ring-ring/30 md:text-sm"
          />
          {pending ? (
            <Loader2Icon className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : search !== "" ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setSearch("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1.5 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <XIcon className="size-4" />
            </button>
          ) : null}
        </div>

        {/* 类别和排序看起来就是两行文字，点开才选 */}
        <NativeSelect
          quiet
          aria-label="类别"
          value={filters.category ?? ""}
          onChange={(event) =>
            go(
              { category: event.target.value || null, page: null },
              { dropAttributeFilters: true },
            )
          }
        >
          <option value="">全部类别</option>
          {categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </NativeSelect>

        {(tags.length > 0 || missingTag) && (
          <NativeSelect
            quiet
            aria-label="标签"
            value={filters.tag ?? ""}
            onChange={(event) => go({ tag: event.target.value || null, page: null })}
          >
            <option value="">全部标签</option>
            {missingTag && <option value={missingTag}>{missingTag}</option>}
            {tags.map((tag) => (
              <option key={tag.id} value={tag.name}>
                {tag.name}（{tag.count}）
              </option>
            ))}
          </NativeSelect>
        )}

        <NativeSelect
          quiet
          aria-label="排序"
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
          className="ml-auto inline-flex h-9 items-center gap-0.5 rounded-full bg-foreground/[0.05] p-1"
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
                "flex h-7 items-center gap-1.5 rounded-full px-2.5 text-sm outline-none transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-3 focus-visible:ring-ring/50",
                view === id
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              <span className="hidden md:inline">{label}</span>
            </Link>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <span className="text-[13px] text-muted-foreground tabular-nums">共 {total} 件</span>

        {showFormat && (
          <div role="group" aria-label="形态" className="inline-flex items-center gap-0.5">
            {(["", "physical", "digital"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={(filters.format ?? "") === value}
                onClick={() => go({ format: value || null, page: null })}
                className={cn(
                  "h-7 rounded-full px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                  (filters.format ?? "") === value
                    ? "bg-foreground/[0.08] font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {value === "" ? "全部形态" : FORMAT_LABELS[value as Format]}
              </button>
            ))}
          </div>
        )}

        {fields.map(({ layer, field }) => {
          const key = `${layer}.${field.key}`;
          return (
            <NativeSelect
              key={key}
              quiet
              aria-label={field.label}
              className="h-7 pl-2.5 pr-7 text-xs"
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
          <Link
            href={buildUrl(path, {})}
            className="rounded-full px-2.5 py-1 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            清除筛选
          </Link>
        )}
      </div>
    </div>
  );
}
