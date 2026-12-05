"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { CheckIcon, PlusIcon, SlidersHorizontalIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { placeItemAction, setAreaSortAction } from "@/app/areas/actions";
import { addHref } from "@/lib/areas/links";
import { AREA_SORT_LABELS, AREA_SORTS, insertAt, type AreaSort } from "@/lib/areas/order";
import { planRow } from "@/lib/images/layout";
import { NativeSelect } from "@/components/item-form/fields";
import { ShelfGrid, TileGrid } from "@/components/card-layouts";
import { PageHeading, pageShellClass } from "@/components/page-bits";
import { Button } from "@/components/ui/button";
import { MoveableCard, SortableCard, type MoveOption } from "./sortable-card";

/**
 * 盒子里的一张卡片。node 是当前视图下的样子，tile 是网格视图下的样子（整理时用）。
 * slot 是它那个类别的栏位形状，排这一行时按它定栏位。
 */
export interface BoxCard {
  id: string;
  node: ReactNode;
  tile: ReactNode;
  slot: number;
}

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

// “移到…”下拉框里各个选项的值
const TO_START = "start";
const TO_END = "end";
const TO_AREA = "area:";

/** 藏品要去的地方：哪个盒子的第几位。每件藏品都要在一个盒子里，没有“移出盒子”这一说。 */
interface Target {
  areaId: string;
  index: number;
}

/**
 * 在本地的数据里挪动一张卡片：还在这个盒子里就是换位置，去别的盒子就是从这里拿走。
 * boxId 为 null 是在“未装盒”里整理：那儿的藏品只能挪进盒子，一律从这儿拿走。
 */
function moveInDraft(list: BoxCard[], cardId: string, boxId: string | null, target: Target): BoxCard[] {
  const card = list.find((entry) => entry.id === cardId);
  if (!card) return list;
  if (target.areaId !== boxId) return list.filter((entry) => entry.id !== cardId);
  return insertAt(list, card, target.index);
}

// 整理时顶上那一栏吸在表头下面：滚到页面底下，“完成整理”也还在手边。
// 页面顶上本来就留着的一段空白（pageShellClass 的上边距）也归它盖住，内容不会从那条缝里露出来
const stickyBarClass =
  "sticky top-16 z-20 -mx-4 -mt-4 border-b border-border/70 bg-background/85 px-4 pt-4 pb-2 backdrop-blur-md sm:-mx-6 sm:-mt-8 sm:px-6 sm:pt-8 lg:-mx-8 lg:px-8";

/**
 * 一个盒子的页面：里面藏品的卡片，加上整理模式。
 * 平时只是把卡片列出来（网格或者陈列架）；点“整理”之后，手动排列的盒子可以拖着调顺序，
 * 任何盒子里都能用“移到…”把卡片挪到别的盒子。盒子的改名、删除、先后不在这儿，在首页上整理。
 */
export function BoxView({ box, cards, others, view, toolbar, flat, flatCount }: BoxViewProps) {
  const router = useRouter();
  const isBox = box.id !== null;
  const [, startTransition] = useTransition();
  // 搜索、筛选时下面是平铺的列表，没有排好的卡片可整理
  const filtered = flat !== undefined;

  const [arranging, setArranging] = useState(false);
  // 整理过程中本地的顺序。null 表示直接用服务器给的数据
  const [draft, setDraft] = useState<BoxCard[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragOrigin, setDragOrigin] = useState<number | null>(null);
  const [overlayWidth, setOverlayWidth] = useState<number | undefined>(undefined);
  // 刚改的排序方式先记在这儿，下拉框马上显示新的；服务器把排好的卡片送回来之后就用它的
  const [sortDraft, setSortDraft] = useState<NonNullable<AreaSort> | null>(null);
  // 还没做完的服务器操作数。不为 0 时说明本地的顺序还没全部存到服务器上。
  const [pending, setPending] = useState(0);
  const saving = pending > 0;

  // 服务器上的数据变了（一次操作做完了）就用服务器的数据校准本地记的顺序。
  // 正在拖动、或者还有改动没存完的时候先不打扰；等存完会再渲染一次，那时再校准。
  const [syncedTo, setSyncedTo] = useState(cards);
  if (cards !== syncedTo && !dragging && !saving) {
    setSyncedTo(cards);
    if (draft) setDraft(cards);
    setSortDraft(null);
  }

  const shown = draft ?? cards;
  // 这个盒现在按什么排
  const sort = box.sort === null ? null : (sortDraft ?? box.sort);
  // 能拖着排顺序的只有手动排列的盒子。未装盒和按时间、名称自动排的盒子里，位置说了不算
  const sortable = sort === "manual";

  const activeCard = activeId ? shown.find((card) => card.id === activeId) : undefined;

  // 排队的保存操作，记着最后一个。
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  // 拖动结束时要用最新的顺序，而事件处理函数拿到的是渲染那一刻的，所以另记一份。
  const latest = useRef(shown);
  useEffect(() => {
    latest.current = shown;
  }, [shown]);

  // 调用服务器。出了错就提示，并且回到服务器上的状态。
  async function runAction(work: () => Promise<unknown>): Promise<void> {
    // 保存操作一个接一个地做，同时发出去的话，后发的可能先被执行，最后留在服务器上的就不是最后一步。
    const turn = saveQueue.current.catch(() => undefined).then(work);
    saveQueue.current = turn;
    try {
      await turn;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "没有保存成功，请稍后再试");
      router.refresh();
    } finally {
      setPending((count) => count - 1);
    }
  }

  /**
   * 记一笔“还没做完的操作”，再调用服务器。
   * 加一要在 startTransition 外面：放进 transition 的更新是低优先级的，React 可能先处理做完时的减一、
   * 后处理这边的加一，中间会有一瞬间显示“没有在保存”，“完成整理”就能点了，其实还有操作排着队。
   */
  const dispatch = (work: () => Promise<unknown>) => {
    setPending((count) => count + 1);
    startTransition(() => runAction(work));
  };

  const moveCard = (cardId: string, target: Target) => {
    setDraft((previous) => moveInDraft(previous ?? cards, cardId, box.id, target));
    dispatch(() => placeItemAction(cardId, target));
  };

  // ---------- 拖动 ----------

  const sensors = useSensors(
    // 手柄按住拖动超过 6 像素才算拖，轻轻点一下不会误触发
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const finishDrag = () => {
    setDragging(false);
    setActiveId(null);
    setOverlayWidth(undefined);
    setDragOrigin(null);
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    setActiveId(String(active.id));
    setOverlayWidth(active.rect.current.initial?.width);
    setDragOrigin(latest.current.findIndex((card) => card.id === String(active.id)));
    setDragging(true);
  };

  // 落在哪张卡片上就是占它的位置；落在原地、或者没落在任何地方，就什么都不用存
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const origin = dragOrigin;
    finishDrag();
    // 没有落在任何地方：回到服务器上的顺序
    if (!over || origin === null || origin < 0) {
      setDraft(cards);
      return;
    }
    const index = latest.current.findIndex((card) => card.id === String(over.id));
    if (index < 0 || index === origin || box.id === null) return;
    moveCard(id, { areaId: box.id, index });
  };

  const handleDragCancel = () => {
    finishDrag();
    setDraft(cards);
  };

  // ---------- “移到…” ----------

  const moveOptions: MoveOption[] = [
    // 手动排列的盒子才有“最前、最后”可言
    ...(sortable
      ? [
          { value: TO_START, label: "本盒最前" },
          { value: TO_END, label: "本盒最后" },
        ]
      : []),
    ...others.map((other) => ({ value: `${TO_AREA}${other.id}`, label: `移到「${other.name}」` })),
  ];
  // 没有能挪去的地方、也拖不了（比如在未装盒里、还没有别的盒子）时，就不放“整理”
  const canArrange = sortable || moveOptions.length > 0;

  const handleMove = (cardId: string, target: string) => {
    if (target === TO_START || target === TO_END) {
      // “最前、最后”只出现在手动排列的盒子里，那一定是个真的盒子（未装盒没有编号）
      if (box.id === null) return;
      // “最后”给一个足够大的数，服务器会把它截到最后
      moveCard(cardId, {
        areaId: box.id,
        index: target === TO_START ? 0 : Number.MAX_SAFE_INTEGER,
      });
    } else if (target.startsWith(TO_AREA)) {
      const areaId = target.slice(TO_AREA.length);
      if (areaId !== box.id) moveCard(cardId, { areaId, index: Number.MAX_SAFE_INTEGER });
    }
  };

  // ---------- 盒里的卡片按什么排 ----------

  const changeSort = (next: AreaSort) => {
    const id = box.id;
    if (id === null || sort === next) return;
    setSortDraft(next);
    dispatch(() => setAreaSortAction(id, next));
  };

  // ---------- 整理的开始和结束 ----------

  const startArranging = () => {
    setDraft(cards);
    setArranging(true);
  };

  const stopArranging = () => {
    setArranging(false);
    // 操作都已经存完了，本地记的顺序可以放掉，换成服务器上的
    setDraft(null);
  };

  const plan = planRow(shown);

  // 搜索、筛选时是平铺的列表，没有盒子里的卡片可整理
  const active = arranging && !filtered;

  let content: ReactNode;
  if (filtered) {
    content = flat;
  } else if (shown.length === 0) {
    content = (
      <p className="flex min-h-32 items-center justify-center rounded-3xl bg-foreground/[0.03] px-6 text-center text-sm leading-relaxed text-muted-foreground">
        {isBox
          ? "这个盒还是空的。点“录入”把东西放进来；别的盒子里的东西，整理时用“移到…”挪过来。"
          : "没有还没装盒的藏品。"}
      </p>
    );
  } else if (active && sortable) {
    content = (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <SortableContext items={shown.map((card) => card.id)} strategy={rectSortingStrategy}>
          <TileGrid plan={plan}>
            {shown.map((card) => (
              <SortableCard
                key={card.id}
                id={card.id}
                moveOptions={moveOptions}
                onMove={(target) => handleMove(card.id, target)}
              >
                {card.tile}
              </SortableCard>
            ))}
          </TileGrid>
        </SortableContext>
        <DragOverlay dropAnimation={{ duration: 160 }}>
          {activeCard && (
            <div
              style={{ width: overlayWidth }}
              className="rotate-1 rounded-3xl bg-background/85 p-1.5 shadow-2xl ring-1 ring-gold/60 backdrop-blur-sm"
            >
              {activeCard.tile}
            </div>
          )}
        </DragOverlay>
      </DndContext>
    );
  } else if (active) {
    // 未装盒和自动排的盒子里位置说了不算，只有“移到…”
    content = (
      <TileGrid plan={plan}>
        {shown.map((card) => (
          <MoveableCard
            key={card.id}
            moveOptions={moveOptions}
            onMove={(target) => handleMove(card.id, target)}
          >
            {card.tile}
          </MoveableCard>
        ))}
      </TileGrid>
    );
  } else if (view === "shelf") {
    content = (
      <ShelfGrid plan={plan}>
        {shown.map((card) => (
          <li key={card.id} className="px-2">
            {card.node}
          </li>
        ))}
      </ShelfGrid>
    );
  } else {
    content = (
      <TileGrid plan={plan}>
        {shown.map((card) => (
          <li key={card.id}>{card.node}</li>
        ))}
      </TileGrid>
    );
  }

  return (
    <main className={pageShellClass}>
      <div className={cn(active && stickyBarClass)}>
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
          {canArrange &&
            !filtered &&
            (active ? (
              // 还有改动没存完的时候先不让退出，否则会先闪回旧的顺序
              <Button disabled={saving} onClick={stopArranging}>
                <CheckIcon />
                {saving ? "正在保存…" : "完成整理"}
              </Button>
            ) : (
              <Button variant="ghost" onClick={startArranging}>
                <SlidersHorizontalIcon />
                整理
              </Button>
            ))}
        </PageHeading>
      </div>

      {toolbar}

      {active && (
        <p
          role="status"
          className={cn(
            "text-sm leading-relaxed text-muted-foreground",
            // 自动排的盒子里那一行只是说明，不用像提示那样醒目
            sortable || !isBox
              ? "rounded-2xl bg-gold/10 px-4 py-2.5"
              : "text-xs",
          )}
        >
          {sortable
            ? "按住手柄拖动可以调整顺序；要挪到别的盒子，用卡片下的“移到…”。"
            : isBox
              ? `这个盒按「${AREA_SORT_LABELS[sort!]}」排，盒里拖动调不了顺序，还是可以挪到别的盒。想手动排，把排序改成「手动排列」。`
              : "用卡片下的“移到…”把藏品放进盒子。"}
        </p>
      )}

      {content}
    </main>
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
