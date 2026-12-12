"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { PlusIcon } from "lucide-react";
import { placeItemAction, setAreaSortAction } from "@/lib/areas/actions";
import { addHref } from "@/lib/areas/links";
import { AREA_SORT_LABELS, AREA_SORTS, insertAt, type AreaSort } from "@/lib/areas/order";
import { NativeSelect } from "@/components/ui/native-select";
import { PageHeading, pageShellClass } from "@/components/shared/page-bits";
import { useCoarsePointer } from "@/components/shared/use-coarse-pointer";
import { Button } from "@/components/ui/button";
import { ArrangeBar, ArrangeButton } from "./arrange-bits";
import { BoxContent, type BoxCard } from "./box-content";
import { moveOptionsOf, targetOf, type MoveOption, type Target } from "./box-moves";
import { useArranging } from "./use-arranging";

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
 * 盒子的改名、删除、先后不在这儿，在首页上整理。
 */
export function BoxView({ box, cards, others, view, toolbar, flat, flatCount }: BoxViewProps) {
  const isBox = box.id !== null;
  // 搜索、筛选时下面是平铺的列表，没有排好的卡片可整理
  const filtered = flat !== undefined;

  // 刚改的排序方式先记在这儿，下拉框马上显示新的；服务器把排好的卡片送回来之后就用它的
  const [sortDraft, setSortDraft] = useState<NonNullable<AreaSort> | null>(null);
  // 拖起来的是第几张：松手时和落点比一比，落在原地就什么都不用存
  const [dragOrigin, setDragOrigin] = useState<number | null>(null);

  const {
    shown,
    activeId,
    overlayWidth,
    saving,
    arranging,
    sensors,
    latest,
    startArranging,
    stopArranging,
    setOrder,
    resetOrder,
    handleDragStart: dragStart,
    finishDrag,
    dispatch,
  } = useArranging(cards, () => setSortDraft(null));

  // 这个盒现在按什么排
  const sort = box.sort === null ? null : (sortDraft ?? box.sort);
  // 能拖着排顺序的是有自己顺序的盒子，手动排的、自动排的都算。未装盒跟着顶上的“排序”走，没有自己的顺序
  const sortable = sort !== null;

  const activeCard = activeId ? shown.find((card) => card.id === activeId) : undefined;

  // 一件藏品在这个盒子里挪到第 index 位（拖着换位置），或者挪到别的盒子的最后（“移到…”）。
  // 本地先改，再交给服务器存
  const moveCard = (cardId: string, target: Target) => {
    const inside = target.areaId === box.id;
    setOrder((previous) =>
      inside ? insertAt(previous, cardId, target.index) : previous.filter((id) => id !== cardId),
    );
    // 在自己的盒子里换位置，而这个盒子是自动排的：看到的顺序加上这一下就成了盒子的顺序，排序变成手动排列。
    // 服务器按同一个规矩存（见 src/lib/areas/mutations.ts 的 placeItem），下拉框这边先改过来
    if (inside && sort !== "manual") setSortDraft("manual");
    dispatch(() => placeItemAction(cardId, target));
  };

  // ---------- 拖动 ----------

  const handleDragStart = (event: DragStartEvent) => {
    setDragOrigin(latest.current.findIndex((card) => card.id === String(event.active.id)));
    dragStart(event);
  };
  // 落在哪张卡片上就是占它的位置；落在原地、或者没落在任何地方，就什么都不用存
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const origin = dragOrigin;
    finishDrag();
    setDragOrigin(null);
    // 没有落在任何地方：回到服务器上的顺序
    if (!over || origin === null || origin < 0) {
      resetOrder();
      return;
    }
    const index = latest.current.findIndex((card) => card.id === String(over.id));
    if (index < 0 || index === origin || box.id === null) return;
    moveCard(id, { areaId: box.id, index });
  };

  const onDragCancel = () => {
    finishDrag();
    setDragOrigin(null);
    resetOrder();
  };

  // ---------- “移到…” ----------

  // “移到…”里只有别的盒子：在自己的盒子里调先后是拖着排，不再给第二条路
  const moveOptions: MoveOption[] = moveOptionsOf(others);
  // 没有能挪去的地方、也拖不了（比如在未装盒里、还没有别的盒子）时，就不放“整理”
  const canArrange = sortable || moveOptions.length > 0;
  const handleMove = (cardId: string, choice: string) => {
    // 认不出的值是哪儿都不去（见 targetOf）
    const to = targetOf(choice);
    if (to) moveCard(cardId, to);
  };

  // ---------- 盒里的卡片按什么排 ----------

  const changeSort = (next: AreaSort) => {
    const id = box.id;
    if (id === null || sort === next) return;
    setSortDraft(next);
    dispatch(() => setAreaSortAction(id, next));
  };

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
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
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
