"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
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
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  GripVerticalIcon,
  PencilIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import {
  createAreaAction,
  deleteAreaAction,
  moveAreaAction,
  renameAreaAction,
} from "@/app/areas/actions";
import { boxHref } from "@/lib/areas/links";
import { insertAt } from "@/lib/areas/order";
import { Button } from "@/components/ui/button";
import { DeleteBoxDialog, NewBoxDialog, RenameBoxDialog } from "./box-dialogs";
import { BoxTile, NewBoxTile, type BoxTileData } from "./box-tile";

/** 首页上的一格盒子：名字、件数，和露出来的那几件。 */
export interface HomeBox extends BoxTileData {
  id: string;
}

interface BoxesHomeProps {
  title: string;
  boxes: HomeBox[];
  // 还没放进任何盒子的藏品。没有就不占一格
  unassigned: { count: number; preview: BoxTileData["preview"] };
  categories: { id: string; label: string }[];
  // 顶上那一行里的搜索和筛选。一件藏品都没有时是 null
  toolbar: ReactNode;
  // 搜索或者筛选时的平铺列表。有它就不显示盒子，也没有整理。
  // 它和盒子放在同一个壳里，搜索那一行在两种情况下是同一个，换了条件开着的那一块才不会重新画一遍
  flat?: ReactNode;
}

type DialogState =
  | null
  | { kind: "new" }
  | { kind: "rename"; box: HomeBox }
  | { kind: "delete"; box: HomeBox };

// 整理时顶上那一栏吸在表头下面：铺满整个宽度，格子从它下面滑过时隔着半透明的底色和虚化。
// 页面顶上本来就留着一段空白（pageShellClass 的上边距），这一栏把它也盖住，内容不会从那条缝里露出来
const stickyBarClass =
  "sticky top-16 z-20 -mx-4 -mt-4 border-b border-border/70 bg-background/85 px-4 pt-4 pb-2 backdrop-blur-md sm:-mx-6 sm:-mt-8 sm:px-6 sm:pt-8 lg:-mx-8 lg:px-8";

// 盒子的格子：手机上两列，电脑上三到四列
const gridClass = "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4";

/**
 * 首页：一个个盒子排成格子，点开一个就是它里面的东西。最后固定一格“新建盒子”。
 * 平时只是把盒子列出来；点“整理”之后可以拖着排盒子的先后，也可以上移、下移、重命名、删除。
 * 盒子里面藏品的顺序不在这儿管，进到那个盒子里整理。
 */
export function BoxesHome({ title, boxes, unassigned, categories, toolbar, flat }: BoxesHomeProps) {
  const router = useRouter();
  const [arranging, setArranging] = useState(false);
  // 整理过程中本地的顺序。null 表示直接用服务器给的数据
  const [draft, setDraft] = useState<string[] | null>(null);
  // 刚改过的名字先记在这儿，服务器把新名字送回来之前先这么显示
  const [names, setNames] = useState<Record<string, string>>({});
  const [dragging, setDragging] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overlayWidth, setOverlayWidth] = useState<number | undefined>(undefined);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [, startTransition] = useTransition();
  // 还没做完的服务器操作数。不为 0 时说明本地的顺序还没全部存到服务器上。
  const [pending, setPending] = useState(0);
  const saving = pending > 0;

  // 服务器上的数据变了（一次操作做完了）就用服务器的数据校准本地记的顺序。
  // 正在拖动、或者还有改动没存完的时候先不打扰；等存完会再渲染一次，那时再校准。
  const [syncedTo, setSyncedTo] = useState(boxes);
  if (boxes !== syncedTo && !dragging && !saving) {
    setSyncedTo(boxes);
    if (draft) setDraft(boxes.map((box) => box.id));
    setNames({});
  }

  const byId = new Map(boxes.map((box) => [box.id, box]));
  const shown = (draft ?? boxes.map((box) => box.id)).flatMap((id) => {
    const box = byId.get(id);
    return box ? [{ ...box, name: names[id] ?? box.name }] : [];
  });
  const activeBox = shown.find((box) => box.id === activeId);

  // 搜索、筛选时是平铺的列表，没有盒子可整理
  const active = arranging && flat === undefined;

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

  const currentOrder = () => draft ?? boxes.map((box) => box.id);

  // 上下移一格
  const shift = (boxId: string, direction: -1 | 1) => {
    const order = currentOrder();
    const index = order.indexOf(boxId);
    if (index < 0) return;
    const target = Math.max(0, Math.min(index + direction, order.length - 1));
    if (target === index) return;
    setDraft(insertAt(order, boxId, target));
    dispatch(() => moveAreaAction(boxId, target));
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
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    setActiveId(String(active.id));
    setOverlayWidth(active.rect.current.initial?.width);
    setDragging(true);
  };

  // 落在哪个盒子上，就排到它的位置上
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    finishDrag();
    if (!over || over.id === active.id) return;
    const id = String(active.id);
    const order = latest.current.map((box) => box.id);
    const target = order.indexOf(String(over.id));
    if (target < 0) return;
    setDraft(insertAt(order, id, target));
    dispatch(() => moveAreaAction(id, target));
  };

  const handleDragCancel = () => {
    finishDrag();
    setDraft(boxes.map((box) => box.id));
  };

  // ---------- 整理的开始和结束 ----------

  const startArranging = () => {
    setDraft(boxes.map((box) => box.id));
    setArranging(true);
  };

  const stopArranging = () => {
    setArranging(false);
    // 操作都已经存完了，本地记的顺序可以放掉，换成服务器上的
    setDraft(null);
    setNames({});
  };

  const unassignedTile =
    unassigned.count > 0 ? (
      <li className="flex flex-col">
        <BoxTile
          data={{ name: "未装盒", count: unassigned.count, preview: unassigned.preview }}
          href={boxHref(null)}
        />
      </li>
    ) : null;

  return (
    <>
      <div className={cn("flex items-center gap-4 sm:gap-6", active && stickyBarClass)}>
        <h1 className="max-sm:sr-only shrink-0 font-serif text-2xl leading-tight font-medium tracking-wide sm:text-[1.75rem]">
          {title}
        </h1>
        {toolbar}
        {flat === undefined && (
          <div className="ml-auto flex shrink-0 items-center">
            {/* 整理的时候即使把盒子全删光了，也要留着这个按钮，不然退不出整理状态 */}
            {active ? (
              // 还有改动没存完的时候先不让退出，否则会先闪回旧的顺序
              <Button disabled={saving} onClick={stopArranging}>
                <CheckIcon />
                {saving ? "正在保存…" : "完成整理"}
              </Button>
            ) : boxes.length > 0 ? (
              <Button variant="ghost" onClick={startArranging}>
                <SlidersHorizontalIcon />
                整理
              </Button>
            ) : null}
          </div>
        )}
      </div>

      {active && (
        <p
          role="status"
          className="rounded-2xl bg-gold/10 px-4 py-2.5 text-sm leading-relaxed text-muted-foreground"
        >
          按住手柄拖动可以排盒子的先后；要挪动盒子里的藏品，进到那个盒子里整理。
        </p>
      )}

      {/* 录入只能在盒子里进行，所以先得有一个盒子。下面紧接着就是“新建盒子”那一格 */}
      {boxes.length === 0 && unassigned.count === 0 && flat === undefined && (
        <div className="flex flex-col items-center gap-3 rounded-3xl bg-foreground/[0.03] px-6 py-12 text-center">
          <p className="font-serif text-2xl">还没有盒子</p>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
            先建一个盒子，再把喜欢的小物收进去。点开盒子，里面就能录入。
          </p>
        </div>
      )}

      {flat ??
        (active ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            <SortableContext items={shown.map((box) => box.id)} strategy={rectSortingStrategy}>
              <ul className={gridClass}>
                {shown.map((box, index) => (
                  <SortableBoxTile
                    key={box.id}
                    box={box}
                    isFirst={index === 0}
                    isLast={index === shown.length - 1}
                    onShift={(direction) => shift(box.id, direction)}
                    onRename={() => setDialog({ kind: "rename", box })}
                    onDelete={() => setDialog({ kind: "delete", box })}
                  />
                ))}
                {unassignedTile}
                <li className="flex flex-col">
                  <NewBoxTile onClick={() => setDialog({ kind: "new" })} />
                </li>
              </ul>
            </SortableContext>
            <DragOverlay dropAnimation={{ duration: 160 }}>
              {activeBox && (
                <div
                  style={{ width: overlayWidth }}
                  className="rotate-1 rounded-3xl bg-background/85 p-1.5 shadow-2xl ring-1 ring-gold/60 backdrop-blur-sm"
                >
                  <BoxTile data={activeBox} href={boxHref(activeBox.id)} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
        ) : (
          <ul className={gridClass}>
            {shown.map((box) => (
              <li key={box.id} className="flex flex-col">
                <BoxTile data={box} href={boxHref(box.id)} />
              </li>
            ))}
            {unassignedTile}
            <li className="flex flex-col">
              <NewBoxTile onClick={() => setDialog({ kind: "new" })} />
            </li>
          </ul>
        ))}

      <NewBoxDialog
        open={dialog?.kind === "new"}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        categories={categories}
        unassignedCount={unassigned.count}
        onCreate={async (name, categoryId) => {
          const result = await createAreaAction(name, categoryId);
          return result.ok ? { ok: true } : { ok: false, error: result.error };
        }}
      />

      {dialog?.kind === "rename" && (
        <RenameBoxDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          currentName={dialog.box.name}
          onRename={async (name) => {
            const id = dialog.box.id;
            const result = await renameAreaAction(id, name);
            if (result.ok) {
              // 服务器上的数据回来之前先在本地把名字改了
              setNames((previous) => ({ ...previous, [id]: name }));
            }
            return result.ok ? { ok: true } : { ok: false, error: result.error };
          }}
        />
      )}

      {dialog?.kind === "delete" && (
        <DeleteBoxDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          name={dialog.box.name}
          itemCount={dialog.box.count}
          // 里面还有东西时要先选一个挪过去的盒子
          others={boxes
            .filter((box) => box.id !== dialog.box.id)
            .map((box) => ({ id: box.id, name: box.name }))}
          onDelete={async (moveTo) => {
            const id = dialog.box.id;
            setDialog(null);
            setDraft((previous) => (previous ?? boxes.map((box) => box.id)).filter((entry) => entry !== id));
            await runAction(() => deleteAreaAction(id, moveTo));
          }}
        />
      )}
    </>
  );
}

/** 整理时的一格盒子：盒子下面有一行手柄和管理按钮，按住手柄能拖着排先后。 */
function SortableBoxTile({
  box,
  isFirst,
  isLast,
  onShift,
  onRename,
  onDelete,
}: {
  box: HomeBox;
  isFirst: boolean;
  isLast: boolean;
  onShift: (direction: -1 | 1) => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: box.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex flex-col", isDragging && "opacity-30")}
    >
      <BoxTile data={box} href={boxHref(box.id)} />
      <div className="mt-1.5 flex flex-wrap items-center gap-0.5">
        {/* touch-none：手指按在手柄上拖动时，不让页面跟着滚动 */}
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="拖动调整顺序"
          title="按住拖动可以排盒子的先后"
          className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-full bg-foreground/[0.06] text-muted-foreground outline-none transition-colors select-none hover:bg-foreground/[0.1] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing pointer-coarse:min-size-10"
        >
          <GripVerticalIcon className="size-4" />
        </button>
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
        <Button variant="ghost" size="icon-sm" aria-label="重命名" title="重命名" onClick={onRename}>
          <PencilIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="删除"
          title="删除"
          className="text-destructive"
          onClick={onDelete}
        >
          <Trash2Icon />
        </Button>
      </div>
    </li>
  );
}
