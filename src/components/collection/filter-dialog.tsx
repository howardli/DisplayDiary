"use client";

// 筛选栏里点“筛选”出来的那个面板（见 filter-bar.tsx）：类别、排序、形态、模板里的字段、标签、视图都收在这里，
// 手机上它贴着屏幕底边弹出来。
import type { ReactNode } from "react";
import Link from "next/link";
import { LayoutGridIcon, Rows3Icon, SlidersHorizontalIcon } from "lucide-react";
import { cn } from "cn";
import type { CategoryInfo } from "@/lib/categories/model";
import type { SearchParams } from "@/lib/core/url";
import { isFiltered } from "@/lib/items/filters";
import { SORT_LABELS, type ItemFilters } from "@/lib/items/types";
import type { UsedTag } from "@/lib/tags/types";
import { FORMAT_LABELS, type Format } from "@/lib/templates/definition";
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
import { NativeSelect } from "@/components/ui/native-select";
import type { FilterField, Patch } from "./filter-model";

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
    on
      ? "bg-background text-foreground shadow-sm ring-1 ring-border/70"
      : "text-muted-foreground hover:text-foreground",
  );

interface PanelProps {
  filters: ItemFilters;
  categories: Pick<CategoryInfo, "id" | "name">[];
  tags: UsedTag[];
  // 网址上现在的全部参数
  params: SearchParams;
  view: "grid" | "shelf";
  // 切到另一个视图去的地址，已经带着网址上的全部条件（见 filter-model.ts 的 viewHrefsOf），不用再拼
  viewHrefs: { grid: string; shelf: string };
  // 选了类别、而它的模板不区分形态时，形态那一项不出
  showFormat: boolean;
  fields: FilterField[];
  missingTag: string | undefined;
  go: (patch: Patch, options?: { dropAttributeFilters?: boolean }) => void;
}

/** 面板里的几项，一字排开；字段多了一起滚动。 */
function FilterPanel({
  filters,
  categories,
  tags,
  params,
  view,
  viewHrefs,
  showFormat,
  fields,
  missingTag,
  go,
}: PanelProps) {
  return (
    <div className="-mx-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-6">
      <FilterItem label="类别">
        <NativeSelect
          aria-label="类别"
          value={filters.category ?? ""}
          onChange={(event) =>
            go(
              { category: event.target.value || null, format: null, page: null },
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
              href={href}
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
  );
}

/** “筛选”按钮，和点开的那个面板。头和“完成”固定着，中间的字段多了一起滚动，手机上“完成”始终够得着。 */
export function FilterDialog({
  filters,
  categories,
  tags,
  params,
  total,
  activeCount,
  view,
  viewHrefs,
  showFormat,
  fields,
  missingTag,
  go,
  clearHref,
}: PanelProps & {
  // 一共几件，写在面板顶上
  total: number;
  // 已经选了几项，写在按钮上
  activeCount: number;
  // 面板底下“清除筛选”去的地址：这一页，不带任何条件
  clearHref: string;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        {/* 选了条件时细线变成金色、底色带一点金：不用点开也知道现在正筛着 */}
        <Button
          variant="outline"
          className={cn(
            "shrink-0",
            activeCount > 0 && "border-gold/45 bg-gold/[0.07] hover:bg-gold/[0.12]",
          )}
          aria-label={activeCount > 0 ? `筛选，已选 ${activeCount} 项` : "筛选"}
        >
          <SlidersHorizontalIcon />
          筛选
          {activeCount > 0 && (
            <span className="rounded-full bg-foreground/[0.08] px-1.5 leading-5 text-xs tabular-nums ring-1 ring-foreground/[0.06]">
              {activeCount}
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

        <FilterPanel
          filters={filters}
          categories={categories}
          tags={tags}
          params={params}
          view={view}
          viewHrefs={viewHrefs}
          showFormat={showFormat}
          fields={fields}
          missingTag={missingTag}
          go={go}
        />

        <DialogFooter className="flex-col sm:flex-row sm:justify-end">
          {isFiltered(filters) && (
            <DialogClose asChild>
              <Button variant="ghost" asChild>
                <Link href={clearHref}>清除筛选</Link>
              </Button>
            </DialogClose>
          )}
          <DialogClose asChild>
            <Button>完成</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
