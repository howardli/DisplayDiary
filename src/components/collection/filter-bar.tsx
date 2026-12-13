"use client";

import { Loader2Icon, SearchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import type { CategoryInfo } from "@/lib/categories/model";
import { buildUrl } from "@/lib/core/url";
import { isFiltered } from "@/lib/items/filters";
import type { ItemFilters } from "@/lib/items/types";
import type { UsedTag } from "@/lib/tags/types";
import { FilterDialog } from "./filter-dialog";
import {
  activeFiltersOf,
  filterFieldsOf,
  missingTagOf,
  viewHrefsOf,
  type ActiveFilter,
  type Patch,
} from "./filter-model";
import { useFilterNavigation } from "./use-filter-navigation";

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

/**
 * 搜索和筛选。条件都记在网址上，改了条件就跳到新的网址，
 * 结果由服务器重新渲染，所以刷新和分享链接都能看到同样的内容。
 *
 * 明面上只有搜索框和一个“筛选”。类别、标签、形态、模板里的字段、排序、视图都收在筛选面板里，
 * 手机上它贴着屏幕底边弹出来。选了的条件列在搜索框下面，每一条都能单独去掉。
 */
export function FilterBar({ view, viewMode, filters, total, categories, tags }: FilterBarProps) {
  const { path, params, pending, search, setSearch, setComposing, go } =
    useFilterNavigation(filters);

  const showFormat = Boolean(!filters.category || filters.template?.hasFormat);
  const fields = filterFieldsOf(filters.template, filters.format);
  const missingTag = missingTagOf(filters, tags);
  // 选了的条件（搜索框里的词不算，它就在眼前）
  const active = activeFiltersOf(filters, categories, fields);
  const viewHrefs = viewHrefsOf(viewMode, path, params);
  // 清除筛选去的地址：这一页去掉所有筛选条件，盒子页原地切换的陈列架排法照样留着
  const clearHref = buildUrl(path, viewMode === "inPlace" && view === "shelf" ? { view } : {});

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        <SearchBox
          pending={pending}
          search={search}
          setSearch={setSearch}
          setComposing={setComposing}
        />

        <FilterDialog
          filters={filters}
          categories={categories}
          tags={tags}
          params={params}
          total={total}
          activeCount={active.length}
          view={view}
          viewHrefs={viewHrefs}
          showFormat={showFormat}
          fields={fields}
          missingTag={missingTag}
          go={go}
          clearHref={clearHref}
        />
      </div>

      {/* 选了条件才出来的一行：一共几件，每一条都能单独去掉 */}
      {isFiltered(filters) && (
        <ActiveChips total={total} active={active} clearHref={clearHref} go={go} />
      )}
    </div>
  );
}

/** 搜索框。等着结果的时候右边转圈，有字的时候右边是清空。 */
function SearchBox({
  pending,
  search,
  setSearch,
  setComposing,
}: {
  pending: boolean;
  search: string;
  setSearch: (search: string) => void;
  setComposing: (composing: boolean) => void;
}) {
  return (
    <div className="relative w-full min-w-0 sm:w-auto sm:max-w-sm sm:flex-1">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="text"
        role="searchbox"
        aria-label="搜索"
        placeholder="搜索标题"
        value={search}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onChange={(event) => setSearch(event.target.value)}
        className="h-10 w-full rounded-full bg-foreground/[0.05] pr-10 pl-10 text-base ring-1 ring-transparent outline-none transition-[box-shadow,background-color] placeholder:text-muted-foreground/80 hover:bg-foreground/[0.07] hover:ring-foreground/[0.06] focus-visible:bg-foreground/[0.07] focus-visible:ring-3 focus-visible:ring-ring/30 md:text-sm pointer-coarse:h-11"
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
  );
}

/** 选了的条件，一条一个，点一下就去掉它；最后是“清除筛选”。 */
function ActiveChips({
  total,
  active,
  clearHref,
  go,
}: {
  total: number;
  active: ActiveFilter[];
  clearHref: string;
  go: (patch: Patch) => void;
}) {
  return (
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
        href={clearHref}
        className="rounded-full px-2.5 py-1 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        清除筛选
      </Link>
    </div>
  );
}
