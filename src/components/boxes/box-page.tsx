"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { PlusIcon } from "lucide-react";
import { addHref } from "@/lib/areas/links";
import { AREA_SORT_LABELS, AREA_SORTS, type AreaSort } from "@/lib/areas/order";
import { NativeSelect } from "@/components/ui/native-select";
import { PageHeading, pageShellClass } from "@/components/shared/page-bits";
import { useCoarsePointer } from "@/components/shared/use-coarse-pointer";
import { Button } from "@/components/ui/button";
import { ArrangeBar, ArrangeButton } from "./arrange-bits";
import { BoxContent, type BoxCard } from "./box-content";
import { moveOptionsOf, type MoveOption } from "./box-moves";
import { useBoxItems } from "./use-box-items";

interface BoxViewProps {
  // 这个盒子。id 为 null 表示“未装盒”：它跟着顶上的“排序”走，没有自己的顺序
  box: { id: string | null; name: string; sort: AreaSort | null };
  cards: BoxCard[];
  // 别的盒子，“移到…”里用
  others: { id: string; name: string }[];
  view: "grid" | "shelf";
  // 搜索和筛选那一行
  toolbar: ReactNode;
  // 搜索、筛选时下面那个平铺的列表（只在这个盒子里找的）。有它就不显示盒子里排好的卡片，也没有排序和整理。
  // 它和卡片放在同一个壳里，搜索那一行在两种情况下是同一个，换了条件开着的那一块才不会重新画一遍
  flat?: ReactNode;
  // 搜索、筛选出来几件
  flatCount?: number;
}

/**
 * 一个盒子的页面：里面藏品的卡片，加上整理模式。
 * 平时只是把卡片列出来（网格或者陈列架）；点“整理”之后可以拖着调顺序，也能用“移到…”把卡片挪到别的盒子。
 * 盒子按最近录入、最近入手、名称自动排的时候也能拖：拖了之后看到的顺序加上这一下就成了盒子的顺序，排序改成手动排列。
 * 盒子的改名、删除、先后不在这儿，在首页上整理。状态和拖动逻辑在 use-box-items.ts。
 */
export function BoxView({ box, cards, others, view, toolbar, flat, flatCount }: BoxViewProps) {
  const isBox = box.id !== null;
  // 搜索、筛选时下面是平铺的列表，没有排好的卡片可整理
  const filtered = flat !== undefined;

  const {
    shown,
    activeId,
    overlayWidth,
    saving,
    arranging,
    sensors,
    sort,
    sortable,
    startArranging,
    stopArranging,
    handleDragStart,
    handleDragEnd,
    handleDragCancel,
    handleMove,
    changeSort,
  } = useBoxItems(box, cards);

  const activeCard = activeId ? shown.find((card) => card.id === activeId) : undefined;
  // “移到…”里只有别的盒子：在自己的盒子里调先后是拖着排，不再给第二条路
  const moveOptions: MoveOption[] = moveOptionsOf(others);
  // 没有能挪去的地方、也拖不了（比如在未装盒里、还没有别的盒子）时，就不放“整理”
  const canArrange = sortable || moveOptions.length > 0;
  // 搜索、筛选时是平铺的列表，没有盒子里的卡片可整理
  const active = arranging && !filtered;

  return (
    <main className={pageShellClass}>
      <ArrangeBar active={active}>
        <PageHeading title={box.name} backHref="/" subtitle={`${flatCount ?? shown.length} 件`}>
          {sort !== null && !filtered && (
            <AreaSortSelect name={box.name} sort={sort} onChange={changeSort} />
          )}
          {/* 录入只能在盒子里进行。“未装盒”只留着以前没装盒的旧藏品，不往里录 */}
          {box.id !== null && !active && (
            <Button asChild>
              <Link href={addHref(box.id)}>
                <PlusIcon />
                录入
              </Link>
            </Button>
          )}
          {canArrange && !filtered && (
            <ArrangeButton
              active={active}
              saving={saving}
              onStart={startArranging}
              onStop={stopArranging}
            />
          )}
        </PageHeading>
      </ArrangeBar>

      {toolbar}

      {active && <ArrangeHint sort={sort} />}

      <BoxContent
        flat={flat}
        shown={shown}
        active={active}
        sortable={sortable}
        view={view}
        isBox={isBox}
        moveOptions={moveOptions}
        sensors={sensors}
        activeCard={activeCard}
        overlayWidth={overlayWidth}
        onMove={handleMove}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      />
    </main>
  );
}

/**
 * 整理时顶上的那一句：怎么拖、怎么挪到别的盒子；盒子是自动排的时候多说明一句，拖了之后以拖完的顺序为准。
 * 未装盒没有自己的顺序，只说怎么挪。
 */
function ArrangeHint({ sort }: { sort: AreaSort | null }) {
  // 鼠标按住卡片就能拖，手指要长按（见 use-arranging.ts），提示里照实说
  const press = useCoarsePointer() ? "长按" : "按住";
  return (
    <p
      role="status"
      className="rounded-2xl bg-gold/10 px-4 py-2.5 text-sm leading-relaxed text-muted-foreground"
    >
      {sort === null
        ? "用卡片下的“移到…”把藏品放进盒子。"
        : sort === "manual"
          ? `${press}卡片拖动可以调整顺序；要挪到别的盒子，用卡片下的“移到…”。`
          : `这个盒现在按「${AREA_SORT_LABELS[sort]}」排。${press}卡片拖动可以调整顺序，拖了之后就按拖完的顺序排（排序改成「手动排列」）；要挪到别的盒子，用卡片下的“移到…”。`}
    </p>
  );
}

/** 盒名旁边的“排序”下拉框：手动排列，或者按最近录入、最近入手、名称排。看起来就是一行文字，点开才选。 */
function AreaSortSelect({
  name,
  sort,
  onChange,
}: {
  name: string;
  sort: AreaSort;
  onChange: (next: AreaSort) => void;
}) {
  return (
    <NativeSelect
      quiet
      aria-label={`${name}的排序`}
      value={sort}
      onChange={(event) => onChange(event.target.value as AreaSort)}
    >
      {AREA_SORTS.map((value) => (
        <option key={value} value={value}>
          {AREA_SORT_LABELS[value]}
        </option>
      ))}
    </NativeSelect>
  );
}
