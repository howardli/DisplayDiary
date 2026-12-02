"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  PencilIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import {
  createAreaAction,
  deleteAreaAction,
  moveAreaAction,
  placeItemAction,
  renameAreaAction,
  setAreaSortAction,
} from "@/app/areas/actions";
import { AREA_SORT_LABELS, AREA_SORTS, insertAt, type AreaSort } from "@/lib/areas/order";
import { planRow } from "@/lib/images/layout";
import { ShelfGrid, TileGrid } from "@/components/card-layouts";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/item-form/fields";
import { DeleteAreaDialog, NewAreaButton, NewAreaDialog, RenameAreaDialog } from "./area-dialogs";
import { SortableCard, type MoveOption } from "./sortable-card";

/** 一张卡片。node 是当前视图下的样子，tile 是网格视图下的样子（整理时用）。slot 是它那个类别的栏位形状，排这一行时按它定栏位。 */
export interface BoardCard {
  id: string;
  node: ReactNode;
  tile: ReactNode;
  slot: number;
}

/** 首页上的一个区。id 为 null 表示“未归类”，它跟着顶上的“排序”走，sort 是 null。 */
export interface BoardSection {
  id: string | null;
  name: string;
  sort: AreaSort | null;
  cards: BoardCard[];
}

interface DisplayBoardProps {
  view: "grid" | "shelf";
  // 各个展示区，最后一个是未归类
  sections: BoardSection[];
  categories: { id: string; label: string }[];
}

// “移到…”下拉框里各个选项的值
const TO_UNASSIGNED = "unassigned";
const TO_START = "start";
const TO_END = "end";
const TO_AREA = "area:";

// 区在页面上的锚点名字，同时也是拖动时放卡片的目标的编号。卡片用的是藏品编号，不会撞上。
const sectionKey = (id: string | null) => `area-${id ?? "unassigned"}`;

type Spot = { sectionId: string | null; index: number };

function locate(list: BoardSection[], cardId: string): Spot | null {
  for (const section of list) {
    const index = section.cards.findIndex((card) => card.id === cardId);
    if (index >= 0) return { sectionId: section.id, index };
  }
  return null;
}

/** 在本地的数据里把一张卡片挪到某个区的第几位。 */
function moveInDraft(list: BoardSection[], cardId: string, target: Spot): BoardSection[] {
  const card = list.flatMap((section) => section.cards).find((entry) => entry.id === cardId);
  if (!card) return list;

  // 先从原来的区拿出来，再放进目标区
  const without = list.map((section) =>
    section.cards.some((entry) => entry.id === cardId)
      ? { ...section, cards: section.cards.filter((entry) => entry.id !== cardId) }
      : section,
  );
  return without.map((section) =>
    section.id === target.sectionId
      ? { ...section, cards: insertAt(section.cards, card, target.index) }
      : section,
  );
}

/** 删除一个区，它里面的卡片接到未归类的最后。 */
function removeInDraft(list: BoardSection[], areaId: string): BoardSection[] {
  const removed = list.find((section) => section.id === areaId);
  if (!removed) return list;
  return list
    .filter((section) => section.id !== areaId)
    .map((section) =>
      section.id === null ? { ...section, cards: [...section.cards, ...removed.cards] } : section,
    );
}

/**
 * 判断拖动中的卡片落在哪里。以指针为准：
 * 1. 指针在哪个区里，就落在那个区。指针落在区与区之间的缝隙里时，选最近的区。
 * 2. 那个区里有别的卡片的话，落在离拖动中的卡片最近的那张上，这样才能排到它的位置。
 *
 * 不按卡片本体的重叠来判断：拖动中的卡片在指针上方，边缘会蹭到上一行的卡片。
 */
const collisionDetection: CollisionDetection = (args) => {
  const { active, pointerCoordinates, droppableContainers } = args;
  const areas = droppableContainers.filter(
    (container) => container.data.current?.kind === "area",
  );
  if (areas.length === 0) return [];

  const inside = pointerCoordinates
    ? pointerWithin({ ...args, droppableContainers: areas })
    : [];
  const areaHits = inside.length > 0 ? inside : closestCorners({ ...args, droppableContainers: areas });
  const area = areas.find((container) => container.id === areaHits[0]?.id)?.node.current;
  if (!area) return [];

  const cardsInside = droppableContainers.filter(
    (container) =>
      // 自己不算
      container.id !== active.id &&
      container.data.current?.kind === "card" &&
      container.node.current &&
      area.contains(container.node.current),
  );
  const cardHits = closestCenter({ ...args, droppableContainers: cardsInside });
  return cardHits.length > 0 ? cardHits : [{ id: area.id }];
};

type DialogState =
  | null
  | { kind: "new" }
  | { kind: "rename"; section: BoardSection }
  | { kind: "delete"; section: BoardSection };

/**
 * 首页的分区显示。平时只是把各个区依次列出来；
 * 点“整理”之后可以拖动排序、把卡片移到别的区、调整区的顺序。
 */
export function DisplayBoard({
  view,
  sections,
  categories,
}: DisplayBoardProps) {
  const router = useRouter();
  // 展示区的个数。“未归类”不算，它永远排在最后。
  const areaCount = sections.filter((section) => section.id !== null).length;
  const hasAreas = areaCount > 0;

  const [arranging, setArranging] = useState(false);
  // 整理过程中本地的顺序。null 表示直接用服务器给的数据。
  const [draft, setDraft] = useState<BoardSection[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragOrigin, setDragOrigin] = useState<Spot | null>(null);
  const [overlayWidth, setOverlayWidth] = useState<number | undefined>(undefined);
  const [dialog, setDialog] = useState<DialogState>(null);
  // 刚改的排序方式先记在这儿，下拉框马上显示新的；服务器把排好的卡片送回来之后就用它的
  const [sortDraft, setSortDraft] = useState<Record<string, AreaSort>>({});
  const [, startTransition] = useTransition();
  // 还没做完的服务器操作数。不为 0 时说明本地的顺序还没全部存到服务器上。
  const [pending, setPending] = useState(0);
  const saving = pending > 0;

  // 服务器上的数据变了（一次操作做完了）就用服务器的数据校准本地记的顺序。
  // 正在拖动、或者还有改动没存完的时候先不打扰；等存完会再渲染一次，那时再校准。
  const [syncedTo, setSyncedTo] = useState(sections);
  if (sections !== syncedTo && !dragging && !saving) {
    setSyncedTo(sections);
    if (draft) setDraft(sections);
    setSortDraft({});
  }

  const shown = draft ?? sections;
  // 每个区现在按什么排
  const sortOf = (section: BoardSection): AreaSort | null =>
    section.id === null ? null : (sortDraft[section.id] ?? section.sort);

  // 排队的保存操作，记着最后一个。
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  // 拖动结束时要用最新的顺序，而事件处理函数拿到的是渲染那一刻的，所以另记一份。
  const latest = useRef(shown);
  useEffect(() => {
    latest.current = shown;
  }, [shown]);


  // 调用服务器。出了错就提示，并且回到服务器上的状态。
  async function runAction(work: () => Promise<unknown>): Promise<void> {
    // 保存操作一个接一个地做。同时发出去的话，后发的可能先被执行，
    // 比如先把卡片移到未归类、再移到别的区，最后留在服务器上的可能是中间那一步。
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
   * 后处理这边的加一。连着挪两张卡片时会有一瞬间显示“没有在保存”，“完成整理”就能点了，
   * 其实还有操作排着队，一离开页面它就丢了。
   */
  const dispatch = (work: () => Promise<unknown>) => {
    setPending((count) => count + 1);
    startTransition(() => runAction(work));
  };

  const moveCard = (cardId: string, target: Spot) => {
    setDraft((previous) => moveInDraft(previous ?? sections, cardId, target));
    dispatch(() => placeItemAction(cardId, { areaId: target.sectionId, index: target.index }));
  };

  // 展示区只能在展示区之间上下移动，“未归类”永远排在最后。
  const shiftSection = (areaId: string, direction: -1 | 1) => {
    setDraft((previous) => {
      const list = previous ?? sections;
      const index = list.findIndex((section) => section.id === areaId);
      if (index < 0) return list;
      const limit = list.filter((section) => section.id !== null).length - 1;
      const target = Math.max(0, Math.min(index + direction, limit));
      return insertAt(list, list[index], target);
    });
    dispatch(() => moveAreaAction(areaId, direction));
  };

  // ---------- 拖动 ----------

  const sensors = useSensors(
    // 手柄按住拖动超过 6 像素才算拖，轻轻点一下不会误触发
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragStart = ({ active }: DragStartEvent) => {
    const id = String(active.id);
    setActiveId(id);
    setOverlayWidth(active.rect.current.initial?.width);
    setDragOrigin(locate(latest.current, id));
    setDragging(true);
  };

  // 拖到别的区上方时，先把卡片在本地挪过去，这样目标区会给它让出位置
  const handleDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !dragging) return;
    const id = String(active.id);
    const overIsCard = over.data.current?.kind === "card";

    setDraft((previous) => {
      const list = previous ?? sections;
      const card = list
        .flatMap((section) => section.cards)
        .find((entry) => entry.id === id);
      if (!card) return list;

      const from = list.find((section) => section.cards.some((entry) => entry.id === id));
      const to = overIsCard
        ? list.find((section) => section.cards.some((entry) => entry.id === String(over.id)))
        : list.find((section) => sectionKey(section.id) === String(over.id));
      // 还在原来的区里：区内的排序由拖动库自己处理，这里不用动
      if (!from || !to || from === to) return list;

      const overIndex = overIsCard
        ? to.cards.findIndex((entry) => entry.id === String(over.id))
        : to.cards.length;
      return list.map((section) => {
        if (section === from) {
          return { ...section, cards: section.cards.filter((entry) => entry.id !== id) };
        }
        return section === to ? { ...section, cards: insertAt(section.cards, card, overIndex) } : section;
      });
    });
  };

  const finishDrag = () => {
    setDragging(false);
    setActiveId(null);
    setOverlayWidth(undefined);
    setDragOrigin(null);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const list = latest.current;
    const origin = dragOrigin;
    // 没有落在任何地方：把拖动途中做过的本地挪动撤销掉
    if (!over || !origin) {
      finishDrag();
      setDraft(sections);
      return;
    }

    const current = locate(list, id);
    if (!current) {
      finishDrag();
      return;
    }

    // 落在另一张卡片上就是占它的位置；落在区里的空白处就是留在当前的位置
    let index = current.index;
    if (String(over.id) !== id && over.data.current?.kind === "card") {
      const overIndex = list
        .find((section) => section.cards.some((entry) => entry.id === String(over.id)))
        ?.cards.findIndex((entry) => entry.id === String(over.id));
      if (overIndex !== undefined && overIndex >= 0) index = overIndex;
    }

    finishDrag();
    if (current.sectionId === origin.sectionId) {
      // 本区里没挪，或者这个区是按入手时间、名称这些自动排的（位置说了不算），就没什么要存
      const staysAuto = sortOf(list.find((section) => section.id === origin.sectionId)!) !== "manual";
      if (index === origin.index || staysAuto) return;
    }
    moveCard(id, { sectionId: current.sectionId, index });
  };

  const handleDragCancel = () => {
    finishDrag();
    setDraft(sections);
  };

  // ---------- “移到…” ----------

  const moveOptionsFor = (section: BoardSection): MoveOption[] => [
    // 手动排列的区才有“最前、最后”可言
    ...(sortOf(section) === "manual"
      ? [
          { value: TO_START, label: "本区最前" },
          { value: TO_END, label: "本区最后" },
        ]
      : []),
    ...shown
      .filter((entry) => entry.id !== null && entry.id !== section.id)
      .map((entry) => ({ value: `${TO_AREA}${entry.id}`, label: `移到「${entry.name}」` })),
    ...(section.id !== null ? [{ value: TO_UNASSIGNED, label: "移到未归类" }] : []),
  ];

  const handleMove = (section: BoardSection, cardId: string, target: string) => {
    if (target === TO_START) moveCard(cardId, { sectionId: section.id, index: 0 });
    else if (target === TO_END) {
      // 一个足够大的数，服务器会把它截到区的最后
      moveCard(cardId, { sectionId: section.id, index: Number.MAX_SAFE_INTEGER });
    } else if (target === TO_UNASSIGNED) moveCard(cardId, { sectionId: null, index: 0 });
    else if (target.startsWith(TO_AREA)) {
      moveCard(cardId, { sectionId: target.slice(TO_AREA.length), index: Number.MAX_SAFE_INTEGER });
    }
  };

  // ---------- 区里的卡片按什么排 ----------

  const changeSort = (section: BoardSection, next: AreaSort) => {
    const id = section.id;
    if (id === null || sortOf(section) === next) return;
    setSortDraft((previous) => ({ ...previous, [id]: next }));
    dispatch(() => setAreaSortAction(id, next));
  };

  // ---------- 展示区本身的管理 ----------

  const startArranging = () => {
    setDraft(sections);
    setArranging(true);
  };

  const stopArranging = () => {
    setArranging(false);
    // 操作都已经存完了，本地记的顺序可以放掉，换成服务器上的
    setDraft(null);
  };

  const dialogSection = dialog?.kind === "rename" || dialog?.kind === "delete" ? dialog.section : null;

  const activeCard = activeId
    ? shown.flatMap((section) => section.cards).find((card) => card.id === activeId)
    : undefined;

  // 吸顶那一栏里列出来的区。没有藏品的未归类不用列出来
  const navLinks = shown.filter((section) => section.id !== null || section.cards.length > 0);

  const newArea = (
    <NewAreaButton
      // 手机上这一栏放不下两个按钮，平时只留“整理”；新建展示区在整理模式里，那儿本来就是在管展示区
      className={arranging || !hasAreas ? undefined : "hidden sm:inline-flex"}
      onClick={() => setDialog({ kind: "new" })}
    />
  );

  return (
    <div className="flex flex-col gap-4 sm:gap-8">
      <BoardBar
        sticky={arranging || navLinks.length > 1}
        // 整理的时候用不着在区之间跳，这一栏让给“新建展示区”和“完成整理”
        links={arranging ? [] : navLinks}
        actions={
          <>
            {newArea}
            {/* 整理的时候即使把展示区全删光了，也要留着这个按钮，不然退不出整理状态 */}
            {arranging ? (
              // 还有改动没存完的时候先不让退出，否则会先闪回旧的顺序
              <Button disabled={saving} onClick={stopArranging}>
                <CheckIcon />
                {saving ? "正在保存…" : "完成整理"}
              </Button>
            ) : hasAreas ? (
              <Button variant="ghost" onClick={startArranging}>
                <SlidersHorizontalIcon />
                整理
              </Button>
            ) : null}
          </>
        }
      />

      {arranging && (
        <p
          role="status"
          className="rounded-2xl bg-gold/10 px-4 py-2.5 text-sm leading-relaxed text-muted-foreground"
        >
          按住手柄拖动排序，也能拖到别的区；不方便拖时用“移到…”。
        </p>
      )}

      {arranging ? (
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="flex flex-col gap-10 sm:gap-14">
            {shown.map((section, index) => (
              <ArrangeSection
                key={sectionKey(section.id)}
                section={section}
                showHeading={hasAreas}
                isFirst={index === 0}
                isLast={section.id === null || index === areaCount - 1}
                moveOptions={moveOptionsFor(section)}
                sort={sortOf(section)}
                onSort={(next) => changeSort(section, next)}
                onMove={(cardId, target) => handleMove(section, cardId, target)}
                onShift={(direction) =>
                  section.id && shiftSection(section.id, direction)
                }
                onRename={() => setDialog({ kind: "rename", section })}
                onDelete={() => setDialog({ kind: "delete", section })}
              />
            ))}
          </div>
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
      ) : (
        <div className="flex flex-col gap-10 sm:gap-14">
          {shown.map((section) => (
            <StaticSection
              key={sectionKey(section.id)}
              section={section}
              sort={sortOf(section)}
              view={view}
              showHeading={hasAreas}
              onSort={(next) => changeSort(section, next)}
            />
          ))}
        </div>
      )}

      <NewAreaDialog
        open={dialog?.kind === "new"}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        categories={categories}
        onCreate={async (name, categoryId) => {
          const result = await createAreaAction(name, categoryId);
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
      />

      {dialogSection && dialog?.kind === "rename" && (
        <RenameAreaDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          currentName={dialogSection.name}
          onRename={async (name) => {
            const id = dialogSection.id;
            if (!id) return { ok: false, error: "未归类不能改名" };
            const result = await renameAreaAction(id, name);
            if (result.ok) {
              // 服务器上的数据回来之前先在本地把名字改了
              setDraft((previous) =>
                (previous ?? sections).map((section) =>
                  section.id === id ? { ...section, name } : section,
                ),
              );
            }
            return result.ok ? { ok: true } : { ok: false, error: result.error };
          }}
        />
      )}

      {dialogSection && dialog?.kind === "delete" && (
        <DeleteAreaDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          name={dialogSection.name}
          itemCount={dialogSection.cards.length}
          onDelete={async () => {
            const id = dialogSection.id;
            setDialog(null);
            if (!id) return;
            setDraft((previous) => removeInDraft(previous ?? sections, id));
            await runAction(() => deleteAreaAction(id));
          }}
        />
      )}
    </div>
  );
}

/**
 * 表头下面的一栏：左边是各个区名，点一下跳到对应的区；右边是整理（或者新建展示区）。
 * 吸在顶上，整理到一半滚到页面底下，“完成整理”也还在手边。手机上区名多了就横向滑动。
 */
function BoardBar({
  sticky,
  links,
  actions,
}: {
  sticky: boolean;
  links: BoardSection[];
  actions: ReactNode;
}) {
  const controls = <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">{actions}</div>;
  if (!sticky) return <div className="flex items-center">{controls}</div>;

  return (
    // 铺满整个宽度，卡片从它下面滑过时隔着半透明的底色和虚化
    <div className="sticky top-16 z-20 -mx-4 flex items-center gap-2 border-b border-border/70 bg-background/85 px-4 backdrop-blur-md sm:-mx-6 sm:gap-3 sm:px-6 lg:-mx-8 lg:px-8">
      {links.length > 0 && (
        <nav
          aria-label="展示区"
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {links.map((section) => (
            <a
              key={sectionKey(section.id)}
              href={`#${sectionKey(section.id)}`}
              className="inline-flex h-11 shrink-0 items-center rounded-full px-3 font-serif text-[15px] tracking-wide text-muted-foreground outline-none transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {section.name}
            </a>
          ))}
        </nav>
      )}
      {controls}
    </div>
  );
}

function SectionTitle({ name, count }: { name: string; count: number }) {
  return (
    <h2 className="flex items-baseline gap-3 font-serif text-2xl leading-tight font-medium tracking-wide">
      {name}
      <span className="font-sans text-[13px] font-normal tracking-normal text-muted-foreground tabular-nums">
        {count} 件
      </span>
    </h2>
  );
}

function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <p className="flex min-h-32 items-center justify-center rounded-3xl bg-foreground/[0.03] px-6 text-center text-sm leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}

/**
 * 区名旁边的“排序”下拉框：手动排列，或者按最近录入、最近入手、名称排。
 * 看起来就是一行文字，点开才选，和顶上筛选栏里的一样。
 */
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

/** 平时看到的一个区：标题（旁边是排序）加卡片。 */
function StaticSection({
  section,
  sort,
  view,
  showHeading,
  onSort,
}: {
  section: BoardSection;
  // 这个区按什么排。未归类是 null，它跟着顶上的“排序”走
  sort: AreaSort | null;
  view: "grid" | "shelf";
  // 一个展示区都没有时不显示“未归类”的标题，看起来和以前一样
  showHeading: boolean;
  onSort: (next: AreaSort) => void;
}) {
  if (section.id === null && section.cards.length === 0) return null;

  return (
    <section
      id={sectionKey(section.id)}
      aria-label={showHeading ? section.name : undefined}
      className="flex scroll-mt-32 flex-col gap-3 sm:gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {showHeading ? (
          <SectionTitle name={section.name} count={section.cards.length} />
        ) : (
          <span />
        )}
        {sort !== null && (
          <AreaSortSelect name={section.name} sort={sort} onChange={onSort} />
        )}
      </div>

      {section.cards.length === 0 ? (
        <EmptyHint>这个区还是空的。整理的时候把别的区的卡片拖进来，或者录入时选这个区。</EmptyHint>
      ) : view === "shelf" ? (
        <ShelfGrid plan={planRow(section.cards)}>
          {section.cards.map((card) => (
            <li key={card.id} className="px-2">
              {card.node}
            </li>
          ))}
        </ShelfGrid>
      ) : (
        <TileGrid plan={planRow(section.cards)}>
          {section.cards.map((card) => (
            <li key={card.id}>{card.node}</li>
          ))}
        </TileGrid>
      )}
    </section>
  );
}

/** 整理时看到的一个区：标题旁有管理按钮，卡片可以拖动、可以移走。 */
function ArrangeSection({
  section,
  sort,
  showHeading,
  isFirst,
  isLast,
  moveOptions,
  onMove,
  onSort,
  onShift,
  onRename,
  onDelete,
}: {
  section: BoardSection;
  sort: AreaSort | null;
  showHeading: boolean;
  isFirst: boolean;
  isLast: boolean;
  moveOptions: MoveOption[];
  onMove: (cardId: string, target: string) => void;
  onSort: (next: AreaSort) => void;
  onShift: (direction: -1 | 1) => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const isArea = section.id !== null;
  // 整个区（连标题一起）都是放卡片的目标，这样空的区和标题旁边也能放
  const { setNodeRef } = useDroppable({ id: sectionKey(section.id), data: { kind: "area" } });

  return (
    <section
      ref={setNodeRef}
      id={sectionKey(section.id)}
      aria-label={showHeading ? section.name : undefined}
      className="flex scroll-mt-32 flex-col gap-3 sm:gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {showHeading ? (
          <SectionTitle name={section.name} count={section.cards.length} />
        ) : (
          <span />
        )}

        {isArea && (
          <div className="flex flex-wrap items-center gap-0.5">
            {sort !== null && (
              <AreaSortSelect name={section.name} sort={sort} onChange={onSort} />
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="上移"
              title="上移"
              disabled={isFirst}
              onClick={() => onShift(-1)}
            >
              <ChevronUpIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="下移"
              title="下移"
              disabled={isLast}
              onClick={() => onShift(1)}
            >
              <ChevronDownIcon />
            </Button>
            <Button variant="ghost" size="sm" onClick={onRename}>
              <PencilIcon />
              重命名
            </Button>
            <Button variant="ghost" size="sm" className="text-destructive" onClick={onDelete}>
              <Trash2Icon />
              删除
            </Button>
          </div>
        )}
      </div>

      {section.cards.length === 0 && (
        <EmptyHint>把别的区的卡片拖到这里，或者整理完之后在录入时选这个区。</EmptyHint>
      )}
      {/* 自动排的区里位置说了不算，拖了也白拖 */}
      {sort !== null && sort !== "manual" && (
        <p role="status" className="text-xs leading-relaxed text-muted-foreground">
          这个区按「{AREA_SORT_LABELS[sort]}」排，区里拖动调不了顺序，还是可以拖到别的区。
          想手动排，把排序改成「手动排列」。
        </p>
      )}
      <SortableContext items={section.cards.map((card) => card.id)} strategy={rectSortingStrategy}>
        <TileGrid plan={planRow(section.cards)}>
            {section.cards.map((card) => (
              // 未归类里的卡片也能拖，这样才能直接把它们拖进某个区
              <SortableCard
                key={card.id}
                id={card.id}
                moveOptions={moveOptions}
                onMove={(target) => onMove(card.id, target)}
              >
                {card.tile}
              </SortableCard>
            ))}
        </TileGrid>
      </SortableContext>
    </section>
  );
}
