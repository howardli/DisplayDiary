"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  LayoutGridIcon,
  Loader2Icon,
  Rows3Icon,
  SearchIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import type { CategoryInfo } from "@/lib/categories/model";
import { FORMAT_KEY, FORMAT_LABELS, filterableFields, type Format } from "@/lib/templates/registry";
import { buildUrl, changeUrl, type SearchParams } from "@/lib/items/filters";
import { SORT_LABELS, type ItemFilters } from "@/lib/items/types";
import type { UsedTag } from "@/lib/tags/queries";
import { NativeSelect } from "@/components/item-form/fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Patch = Record<string, string | number | null>;

interface FilterBarProps {
  // 当前是哪个视图
  view: "grid" | "shelf";
  // 切到另一个视图时去哪儿，都带着同样的筛选条件。
  // pages 是在两页之间切换：网格是首页，陈列架是 /shelf。
  // inPlace 是留在这一页上换排法（盒子里），用网址上的 view 记着是哪一种
  viewMode: "pages" | "inPlace";
  filters: ItemFilters;
  total: number;
  // 这个空间能用的类别和正在用的标签
  categories: Pick<CategoryInfo, "id" | "name">[];
  tags: UsedTag[];
}

/** 已经选了的一个条件，带着怎么去掉它。 */
interface ActiveFilter {
  key: string;
  label: string;
  clear: Patch;
}

/** 筛选面板里的一项：上面一行小标题，下面是控件。 */
function FilterItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="label-caps">{label}</span>
      {children}
    </div>
  );
}

/** 一排里选一个：淡底色的胶囊里几个选项，选中的亮起来。 */
function Segmented({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex h-9 w-fit max-w-full items-center gap-0.5 rounded-full bg-foreground/[0.05] p-1 pointer-coarse:h-11"
    >
      {children}
    </div>
  );
}

const segmentClass = (on: boolean) =>
  cn(
    "flex h-7 items-center gap-1.5 rounded-full px-3 text-sm outline-none transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-9",
    on ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
  );

/**
 * 搜索和筛选。条件都记在网址上，改了条件就跳到新的网址，
 * 结果由服务器重新渲染，所以刷新和分享链接都能看到同样的内容。
 *
 * 明面上只有搜索框和一个“筛选”。类别、标签、形态、模板里的字段、排序、视图都收在筛选面板里，
 * 手机上它贴着屏幕底边弹出来。选了的条件列在搜索框下面，每一条都能单独去掉。
 */
export function FilterBar({ view, viewMode, filters, total, categories, tags }: FilterBarProps) {
  const router = useRouter();
  const path = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState(filters.q ?? "");

  const params: SearchParams = Object.fromEntries(searchParams.entries());
  // 模板里的字段怎么筛，看选中的类别用的模板。它已经在服务器上合成好，跟着筛选条件一起给过来
  const template = filters.template;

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
  // 模板里能筛的字段。版本层的“形态”不单列：它和上面的形态是同一个属性，形态那一排已经能选
  const fields = template
    ? filterableFields(template, filters.format).filter(
        ({ layer, field }) => !(layer === "edition" && field.key === FORMAT_KEY),
      )
    : [];
  // 选中的标签已经没有藏品在用了，比如刚才删掉了一件，也给它留一个选项
  const missingTag =
    filters.tag && !tags.some((tag) => tag.name === filters.tag) ? filters.tag : undefined;

  // 选了的条件（搜索框里的词不算，它就在眼前）
  const active: ActiveFilter[] = [];
  if (filters.category) {
    const name = categories.find((item) => item.id === filters.category)?.name;
    active.push({ key: "category", label: name ?? "类别", clear: { category: null } });
  }
  if (filters.tag) active.push({ key: "tag", label: filters.tag, clear: { tag: null } });
  if (filters.format) {
    active.push({ key: "format", label: FORMAT_LABELS[filters.format], clear: { format: null } });
  }
  for (const attribute of filters.attributes) {
    const key = `${attribute.layer}.${attribute.key}`;
    const field = fields.find(
      ({ layer, field }) => layer === attribute.layer && field.key === attribute.key,
    )?.field;
    const option = field?.options?.find((item) => item.value === attribute.value);
    active.push({ key, label: option?.label ?? attribute.value, clear: { [key]: null } });
  }

  // 切换视图时去的两个地址
  const viewHrefs =
    viewMode === "pages"
      ? { grid: buildUrl("/", params), shelf: buildUrl("/shelf", params) }
      : {
          grid: buildUrl(path, { ...params, view: null }),
          shelf: buildUrl(path, { ...params, view: "shelf" }),
        };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        <div className="relative w-full min-w-0 sm:w-auto sm:max-w-sm sm:flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            role="searchbox"
            aria-label="搜索"
            placeholder="搜索标题"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-10 w-full rounded-full bg-foreground/[0.05] pr-10 pl-10 text-base outline-none transition-[box-shadow,background-color] placeholder:text-muted-foreground/80 focus-visible:bg-foreground/[0.07] focus-visible:ring-3 focus-visible:ring-ring/30 md:text-sm pointer-coarse:h-11"
          />
          {pending ? (
            <Loader2Icon className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : search !== "" ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setSearch("")}
              className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:right-1 pointer-coarse:size-9"
            >
              <XIcon className="size-4" />
            </button>
          ) : null}
        </div>

        <Dialog>
          <DialogTrigger asChild>
            <Button
              variant="outline"
              className="shrink-0"
              aria-label={active.length > 0 ? `筛选，已选 ${active.length} 项` : "筛选"}
            >
              <SlidersHorizontalIcon />
              筛选
              {active.length > 0 && (
                <span className="rounded-full bg-foreground/[0.08] px-1.5 leading-5 text-xs tabular-nums">
                  {active.length}
                </span>
              )}
            </Button>
          </DialogTrigger>
          {/* 头和“完成”固定着，中间的字段多了一起滚动，手机上“完成”始终够得着 */}
          <DialogContent phoneSheet className="flex max-h-[85dvh] flex-col overflow-hidden">
            <DialogHeader>
              <DialogTitle>筛选</DialogTitle>
              <DialogDescription>共 {total} 件</DialogDescription>
            </DialogHeader>

            <div className="-mx-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-6">
              <FilterItem label="类别">
                <NativeSelect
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
              </FilterItem>

              <FilterItem label="排序">
                <NativeSelect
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
              </FilterItem>

              {showFormat && (
                <FilterItem label="形态">
                  <Segmented label="形态">
                    {(["", "physical", "digital"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={(filters.format ?? "") === value}
                        onClick={() => go({ format: value || null, page: null })}
                        className={segmentClass((filters.format ?? "") === value)}
                      >
                        {value === "" ? "全部形态" : FORMAT_LABELS[value as Format]}
                      </button>
                    ))}
                  </Segmented>
                </FilterItem>
              )}

              {fields.map(({ layer, field }) => {
                const key = `${layer}.${field.key}`;
                return (
                  <FilterItem key={key} label={field.label}>
                    <NativeSelect
                      aria-label={field.label}
                      value={params[key] ?? ""}
                      onChange={(event) => go({ [key]: event.target.value || null, page: null })}
                    >
                      <option value="">全部</option>
                      {field.options?.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </FilterItem>
                );
              })}

              {(tags.length > 0 || missingTag) && (
                <FilterItem label="标签">
                  <NativeSelect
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
                </FilterItem>
              )}

              <FilterItem label="视图">
                <Segmented label="视图">
                  {(
                    [
                      { id: "grid", href: viewHrefs.grid, label: "网格", icon: LayoutGridIcon },
                      { id: "shelf", href: viewHrefs.shelf, label: "陈列架", icon: Rows3Icon },
                    ] as const
                  ).map(({ id, href, label, icon: Icon }) => (
                    <Link
                      key={id}
                      href={buildUrl(href, params)}
                      aria-label={label}
                      aria-current={view === id ? "page" : undefined}
                      className={segmentClass(view === id)}
                    >
                      <Icon className="size-4" />
                      {label}
                    </Link>
                  ))}
                </Segmented>
              </FilterItem>
            </div>

            <DialogFooter className="flex-col sm:flex-row sm:justify-end">
              {filtered && (
                <DialogClose asChild>
                  <Button variant="ghost" asChild>
                    <Link href={buildUrl(path, {})}>清除筛选</Link>
                  </Button>
                </DialogClose>
              )}
              <DialogClose asChild>
                <Button>完成</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* 选了条件才出来的一行：一共几件，每一条都能单独去掉 */}
      {filtered && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
          <span className="text-[13px] text-muted-foreground tabular-nums">共 {total} 件</span>
          {active.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-label={`去掉「${item.label}」`}
              onClick={() => go({ ...item.clear, page: null })}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-foreground/[0.07] pr-1.5 pl-2.5 text-[13px] outline-none transition-colors hover:bg-foreground/[0.12] focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-8"
            >
              {item.label}
              <XIcon className="size-3" />
            </button>
          ))}
          <Link
            href={buildUrl(path, {})}
            className="rounded-full px-2.5 py-1 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            清除筛选
          </Link>
        </div>
      )}
    </div>
  );
}
