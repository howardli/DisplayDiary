"use client";

import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createAreaAction, deleteAreaAction, renameAreaAction } from "@/lib/areas/actions";
import type { AreaResult, BoxOption } from "@/lib/areas/model";
import { BOX_SORT_LABELS, BOX_SORTS, type BoxSort } from "@/lib/areas/order";
import { deleteTargetsOf, reparentTargetsOf } from "@/lib/areas/tree";
import { CollectionTop } from "@/components/shared/page-bits";
import { useCoarsePointer } from "@/components/shared/use-coarse-pointer";
import { NativeSelect } from "@/components/ui/native-select";
import { ArrangeBar, ArrangeButton } from "./arrange-bits";
import { DeleteBoxDialog, NewBoxDialog, RenameBoxDialog } from "./box-dialogs";
import { boxMoveOptionsOf } from "./box-moves";
import type { BoxTileData, HomeBox } from "./box-tile";
import { HomeGrid } from "./home-box-grid";
import { useBoxOrder } from "./use-box-order";

interface BoxesHomeProps {
  title: string;
  boxes: HomeBox[];
  // 全空间所有盒子（树形扁平清单），用于“移到…”和删除弹窗的目标列表
  allBoxes: BoxOption[];
  // 首页的盒子按什么排（见 src/lib/areas/order.ts 的 BOX_SORTS）。没给就是手动排列
  boxSort?: BoxSort;
  // 还没放进任何盒子的藏品。没有就不占一格
  unassigned: { count: number; preview: BoxTileData["preview"] };
  categories: { id: string; label: string }[];
  // 顶上那一行里的搜索和筛选。一件藏品都没有时是 null
  toolbar: ReactNode;
  // 搜索或者筛选时的平铺列表。有它就不显示盒子，也没有排序和整理。
  flat?: ReactNode;
}

type DialogState =
  | null
  | { kind: "new" }
  | { kind: "rename"; box: HomeBox }
  | { kind: "delete"; box: HomeBox };

/**
 * 首页：顶层盒子排成格子，点开一个就是它里面的子盒子和藏品。最后固定一格“新建盒子”。
 * 平时只是把盒子列出来，按“排序”选的方式排：手动排列（默认）、最近新建或者名称。
 * 点“整理”之后可以拖着排先后、用“移到…”把盒子放进别的盒子、重命名或删除。
 */
export function BoxesHome({
  title,
  boxes,
  allBoxes,
  boxSort = "manual",
  unassigned,
  categories,
  toolbar,
  flat,
}: BoxesHomeProps) {
  // 刚改过的名字先记在这儿，服务器把新名字送回来之前先这么显示
  const [names, setNames] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<DialogState>(null);

  const {
    shown: ordered,
    activeId,
    overlayWidth,
    saving,
    arranging,
    sensors,
    sort,
    startArranging,
    stopArranging: stop,
    setOrder,
    changeSort,
    handleMove,
    handleDragStart,
    handleDragEnd,
    handleDragCancel,
    runAction,
  } = useBoxOrder(boxes, boxSort, () => setNames({}));
  const shown = ordered.map((box) => ({ ...box, name: names[box.id] ?? box.name }));
  const activeBox = shown.find((box) => box.id === activeId);
  // 搜索、筛选时是平铺的列表，没有盒子可整理
  const active = arranging && flat === undefined;

  // 盒子不到两个就没有先后可排，“排序”不用放
  const showSort = flat === undefined && boxes.length > 1;
  const sortControl = (className: string) =>
    showSort ? (
      <div className={className}>
        <BoxSortSelect sort={sort} onChange={changeSort} />
      </div>
    ) : null;

  const stopArranging = () => {
    stop();
    setNames({});
  };

  return (
    <>
      <ArrangeBar active={active}>
        <CollectionTop title={title} toolbar={toolbar}>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {sortControl("hidden sm:block")}
            {/* 整理的时候即使把盒子全删光了，也要留着这个按钮，不然退不出整理状态 */}
            {flat === undefined && (active || boxes.length > 0) && (
              <ArrangeButton
                active={active}
                saving={saving}
                onStart={startArranging}
                onStop={stopArranging}
              />
            )}
          </div>
        </CollectionTop>
      </ArrangeBar>

      {active && (
        <ArrangeHint sort={sort}>{sortControl("-my-2 me-1 inline-block sm:hidden")}</ArrangeHint>
      )}

      {/* 录入只能在盒子里进行，所以先得有一个盒子 */}
      {boxes.length === 0 && unassigned.count === 0 && flat === undefined && <EmptyHome />}

      {flat ?? (
        <HomeGrid
          shown={shown}
          unassigned={unassigned}
          onNew={() => setDialog({ kind: "new" })}
          arrange={
            active
              ? {
                  sensors,
                  activeBox,
                  overlayWidth,
                  moveOptionsFor: (box) =>
                    boxMoveOptionsOf(reparentTargetsOf(allBoxes, box.id), false),
                  onMove: handleMove,
                  onDragStart: handleDragStart,
                  onDragEnd: handleDragEnd,
                  onDragCancel: handleDragCancel,
                  onRename: (box) => setDialog({ kind: "rename", box }),
                  onDelete: (box) => setDialog({ kind: "delete", box }),
                }
              : null
          }
        />
      )}

      <HomeBoxDialogs
        dialog={dialog}
        setDialog={setDialog}
        allBoxes={allBoxes}
        unassigned={unassigned}
        categories={categories}
        setNames={setNames}
        setOrder={setOrder}
        runAction={runAction}
      />
    </>
  );
}

/** 一件藏品、一个盒子都没有时首页上的那一段：让人先建一个盒子。 */
function EmptyHome() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl bg-foreground/[0.03] px-6 py-12 text-center">
      <p className="font-serif text-2xl">还没有盒子</p>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        先建一个盒子，再把喜欢的小物收进去。点开盒子，里面就能录入，也能再建子盒子。
      </p>
    </div>
  );
}

/** 整理时顶上的那一段话：怎么拖、怎么挪进别的盒子。 */
function ArrangeHint({ sort, children }: { sort: BoxSort; children: ReactNode }) {
  const press = useCoarsePointer() ? "长按" : "按住";
  return (
    <div
      role="status"
      className="rounded-2xl bg-gold/10 px-4 py-2.5 text-sm leading-relaxed text-muted-foreground"
    >
      {children}
      <span>
        {sort === "manual"
          ? `${press}盒子拖动可以排盒子的先后；用下面的“移到…”可以把盒子放进别的盒子里。`
          : `盒子现在按「${BOX_SORT_LABELS[sort]}」排。${press}盒子拖动可以调先后，拖了之后就按拖完的顺序排（排序改成「手动排列」）；用下面的“移到…”可以把盒子放进别的盒子里。`}
      </span>
    </div>
  );
}

/** 首页的“排序”下拉框：盒子按手动排列（默认，就是拖出来的先后）、最近新建或者名称排。 */
function BoxSortSelect({
  sort,
  onChange,
}: {
  sort: BoxSort;
  onChange: (next: BoxSort) => void;
}) {
  return (
    <NativeSelect
      quiet
      aria-label="盒子的排序"
      value={sort}
      onChange={(event) => onChange(event.target.value as BoxSort)}
    >
      {BOX_SORTS.map((value) => (
        <option key={value} value={value}>
          {BOX_SORT_LABELS[value]}
        </option>
      ))}
    </NativeSelect>
  );
}

/** 首页上盒子相关的三个弹窗：新建、改名、删除。 */
function HomeBoxDialogs({
  dialog,
  setDialog,
  allBoxes,
  unassigned,
  categories,
  setNames,
  setOrder,
  runAction,
}: {
  dialog: DialogState;
  setDialog: Dispatch<SetStateAction<DialogState>>;
  allBoxes: BoxOption[];
  unassigned: BoxesHomeProps["unassigned"];
  categories: BoxesHomeProps["categories"];
  setNames: Dispatch<SetStateAction<Record<string, string>>>;
  setOrder: (update: (previous: string[]) => string[]) => void;
  runAction: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const close = () => setDialog(null);
  return (
    <>
      <NewBoxDialog
        open={dialog?.kind === "new"}
        onOpenChange={close}
        categories={categories}
        unassignedCount={unassigned.count}
        onCreate={(name, fillWithCategory) => createAreaAction(name, { fillWithCategory })}
      />

      {dialog?.kind === "rename" && (
        <RenameBoxDialog
          onOpenChange={close}
          currentName={dialog.box.name}
          onRename={async (name) => {
            const id = dialog.box.id;
            let result: AreaResult = { ok: false, error: "没有保存成功，请稍后再试" };
            await runAction(async () => {
              result = await renameAreaAction(id, name);
              if (result.ok) setNames((previous) => ({ ...previous, [id]: name }));
            });
            return result;
          }}
        />
      )}

      {dialog?.kind === "delete" && (
        <DeleteBoxDialog
          onOpenChange={close}
          name={dialog.box.name}
          directItemCount={dialog.box.directCount}
          childBoxCount={dialog.box.childCount}
          others={deleteTargetsOf(allBoxes, dialog.box.id).map((box) => ({
            id: box.id,
            label: box.path,
          }))}
          onDelete={async (moveTo) => {
            const id = dialog.box.id;
            let result: AreaResult = { ok: false, error: "没有删除成功，请稍后再试" };
            await runAction(async () => {
              result = await deleteAreaAction(id, moveTo);
              if (result.ok) setOrder((previous) => previous.filter((entry) => entry !== id));
            });
            return result;
          }}
        />
      )}
    </>
  );
}
