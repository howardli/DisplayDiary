"use client";

import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createAreaAction, deleteAreaAction, renameAreaAction } from "@/lib/areas/actions";
import { BOX_SORT_LABELS, BOX_SORTS, type BoxSort } from "@/lib/areas/order";
import { CollectionTop } from "@/components/shared/page-bits";
import { useCoarsePointer } from "@/components/shared/use-coarse-pointer";
import { NativeSelect } from "@/components/ui/native-select";
import type { BoxTileData, HomeBox } from "./box-tile";
import { ArrangeBar, ArrangeButton } from "./arrange-bits";
import { HomeGrid } from "./home-box-grid";
import { DeleteBoxDialog, NewBoxDialog, RenameBoxDialog } from "./box-dialogs";
import { useBoxOrder } from "./use-box-order";

interface BoxesHomeProps {
  title: string;
  boxes: HomeBox[];
  // 首页的盒子按什么排（见 src/lib/areas/order.ts 的 BOX_SORTS）。没给就是手动排列
  boxSort?: BoxSort;
  // 还没放进任何盒子的藏品。没有就不占一格
  unassigned: { count: number; preview: BoxTileData["preview"] };
  categories: { id: string; label: string }[];
  // 顶上那一行里的搜索和筛选。一件藏品都没有时是 null
  toolbar: ReactNode;
  // 搜索或者筛选时的平铺列表。有它就不显示盒子，也没有排序和整理。
  // 它和盒子放在同一个壳里，搜索那一行在两种情况下是同一个，换了条件开着的那一块才不会重新画一遍
  flat?: ReactNode;
}

type DialogState =
  | null
  | { kind: "new" }
  | { kind: "rename"; box: HomeBox }
  | { kind: "delete"; box: HomeBox };

/**
 * 首页：一个个盒子排成格子，点开一个就是它里面的东西。最后固定一格“新建盒子”。
 * 平时只是把盒子列出来，按“排序”选的方式排：手动排列（默认）、最近新建或者名称。
 * 点“整理”之后可以重命名、删除，也能按住整格盒子拖着排盒子的先后，或者上移、下移；盒子是自动排的也一样能拖，
 * 拖了之后看到的顺序加上这一下就成了新的顺序，排序改成手动排列（见 use-box-order.ts）。
 * 盒子里面藏品的顺序不在这儿管，进到那个盒子里整理。
 */
export function BoxesHome({
  title,
  boxes,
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
    handleDragStart,
    handleDragEnd,
    handleDragCancel,
    shift,
    runAction,
  } = useBoxOrder(boxes, boxSort, () => setNames({}));
  const shown = ordered.map((box) => ({ ...box, name: names[box.id] ?? box.name }));
  const activeBox = shown.find((box) => box.id === activeId);
  // 搜索、筛选时是平铺的列表，没有盒子可整理
  const active = arranging && flat === undefined;

  // 盒子不到两个就没有先后可排，“排序”不用放
  const showSort = flat === undefined && boxes.length > 1;
  // “排序”的下拉框。电脑上放在顶上那一行；手机上那一行放不下，放在整理时提示那一段话的开头，和文字排在同一行。
  // 放在提示里时它比一行字高，上下各让出去一点（-my-2），那一行的高度基本不变
  const sortControl = (className: string) =>
    showSort ? (
      <div className={className}>
        <BoxSortSelect sort={sort} onChange={changeSort} />
      </div>
    ) : null;

  // 操作都已经存完了，本地记的顺序放掉；刚改过的名字也一样，服务器送回来的是什么就显示什么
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
            {flat === undefined &&
              (active || boxes.length > 0) && (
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
        <ArrangeHint sort={sort}>
          {sortControl("-my-2 me-1 inline-block sm:hidden")}
        </ArrangeHint>
      )}

      {/* 录入只能在盒子里进行，所以先得有一个盒子 */}
      {boxes.length === 0 && unassigned.count === 0 && flat === undefined && <EmptyHome />}

      {flat ?? (
        <HomeGrid
          shown={shown}
          unassigned={unassigned}
          onNew={() => setDialog({ kind: "new" })}
          // 整理时才带着整理要的那几样
          arrange={
            active
              ? {
                  sensors,
                  activeBox,
                  overlayWidth,
                  onDragStart: handleDragStart,
                  onDragEnd: handleDragEnd,
                  onDragCancel: handleDragCancel,
                  onShift: shift,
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
        boxes={boxes}
        unassigned={unassigned}
        categories={categories}
        setNames={setNames}
        setOrder={setOrder}
        runAction={runAction}
      />
    </>
  );
}

/** 一件藏品、一个盒子都没有时首页上的那一段：让人先建一个盒子。录入只能在盒子里进行，所以先得有一个盒子。 */
function EmptyHome() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl bg-foreground/[0.03] px-6 py-12 text-center">
      <p className="font-serif text-2xl">还没有盒子</p>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        先建一个盒子，再把喜欢的小物收进去。点开盒子，里面就能录入。
      </p>
    </div>
  );
}

/**
 * 整理时顶上的那一段话：怎么拖；盒子是自动排的时候多说明一句，拖了之后以拖完的顺序为准。
 * 手机上顶上那一行放不下“排序”，它排在 children 里、这段话的开头；电脑上没有，它在顶上那一行。
 */
function ArrangeHint({
  sort,
  children,
}: {
  sort: BoxSort;
  children: ReactNode;
}) {
  // 鼠标按住盒子就能拖，手指要长按（见 use-arranging.ts），提示里照实说
  const press = useCoarsePointer() ? "长按" : "按住";
  return (
    <div
      role="status"
      className="rounded-2xl bg-gold/10 px-4 py-2.5 text-sm leading-relaxed text-muted-foreground"
    >
      {children}
      <span>
        {sort === "manual"
          ? `${press}盒子拖动可以排盒子的先后；要挪动盒子里的藏品，进到那个盒子里整理。`
          : `盒子现在按「${BOX_SORT_LABELS[sort]}」排。${press}盒子拖动可以调先后，拖了之后就按拖完的顺序排（排序改成「手动排列」）；要挪动盒子里的藏品，进到那个盒子里整理。`}
      </span>
    </div>
  );
}

/** 首页的“排序”下拉框：盒子按手动排列（默认，就是拖出来的先后）、最近新建或者名称排。看起来就是一行文字，点开才选。 */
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

/** 首页上盒子相关的三个弹窗，打开的是哪一个由 dialog 说：新建、改名、删除。 */
function HomeBoxDialogs({
  dialog,
  setDialog,
  boxes,
  unassigned,
  categories,
  setNames,
  setOrder,
  runAction,
}: {
  dialog: DialogState;
  setDialog: Dispatch<SetStateAction<DialogState>>;
  boxes: HomeBox[];
  unassigned: BoxesHomeProps["unassigned"];
  categories: BoxesHomeProps["categories"];
  setNames: Dispatch<SetStateAction<Record<string, string>>>;
  // 整理中删掉一个盒子：先把它从本地的顺序里拿走
  setOrder: (update: (previous: string[]) => string[]) => void;
  runAction: (work: () => Promise<unknown>) => Promise<void>;
}) {
  // 关掉弹窗就是不开它了
  const close = () => setDialog(null);
  return (
    <>
    <NewBoxDialog
      open={dialog?.kind === "new"}
      onOpenChange={close}
      categories={categories}
      unassignedCount={unassigned.count}
      onCreate={createAreaAction}
    />

    {dialog?.kind === "rename" && (
      <RenameBoxDialog
        onOpenChange={close}
        currentName={dialog.box.name}
        onRename={async (name) => {
          const result = await renameAreaAction(dialog.box.id, name);
          // 服务器上的数据回来之前先在本地把名字改了
          if (result.ok) setNames((previous) => ({ ...previous, [dialog.box.id]: name }));
          return result;
        }}
      />
    )}

    {dialog?.kind === "delete" && (
      <DeleteBoxDialog
        onOpenChange={close}
        name={dialog.box.name}
        itemCount={dialog.box.count}
        // 里面还有东西时要先选一个挪过去的盒子
        others={boxes
          .filter((box) => box.id !== dialog.box.id)
          .map((box) => ({ id: box.id, name: box.name }))}
        onDelete={async (moveTo) => {
          const id = dialog.box.id;
          setDialog(null);
          setOrder((previous) => previous.filter((entry) => entry !== id));
          await runAction(() => deleteAreaAction(id, moveTo));
        }}
      />
    )}
    </>
  );
}
