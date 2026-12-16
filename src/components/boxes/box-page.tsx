"use client";

import { Fragment, useState, type ReactNode } from "react";
import Link from "next/link";
import { FolderPlusIcon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import { addHref, boxHref } from "@/lib/areas/links";
import type { BoxCrumb, BoxOption } from "@/lib/areas/model";
import { AREA_SORT_LABELS, AREA_SORTS, type AreaSort } from "@/lib/areas/order";
import { NativeSelect } from "@/components/ui/native-select";
import { PageHeading, headingRowClass, pageShellClass } from "@/components/shared/page-bits";
import { useCoarsePointer } from "@/components/shared/use-coarse-pointer";
import { Button } from "@/components/ui/button";
import { ArrangeBar, ArrangeButton } from "./arrange-bits";
import { BoxContent, type BoxCard } from "./box-content";
import { moveOptionsOf, type MoveOption } from "./box-moves";
import type { HomeBox } from "./box-tile";
import { ChildBoxesSection } from "./child-boxes-section";
import { useBoxItems } from "./use-box-items";
import { useChildBoxes } from "./use-child-boxes";

interface BoxViewProps {
  // 这个盒子。id 为 null 表示“未装盒”：它跟着顶上的“排序”走，没有自己的顺序，也不能放子盒子
  box: {
    id: string | null;
    name: string;
    parentId: string | null;
    sort: AreaSort | null;
    ancestors: BoxCrumb[];
    totalCount: number;
  };
  // 直接子盒子，排在藏品上方
  childBoxes: HomeBox[];
  cards: BoxCard[];
  // 全空间所有盒子（树形扁平清单），用于藏品与子盒子的“移到…”及删除弹窗
  allBoxes: BoxOption[];
  view: "grid" | "shelf";
  // 搜索和筛选那一行
  toolbar: ReactNode;
  // 搜索、筛选时下面那个平铺的列表（覆盖这个盒子及所有子盒子）。有它就不显示子盒子和排好的卡片
  flat?: ReactNode;
  // 搜索、筛选出来几件
  flatCount?: number;
}

/**
 * 一个盒子的页面：上方是直接子盒子（如果有），下方是直接藏品，加上统一的整理模式。
 * 点“整理”之后子盒子可以拖动排先后、移到别处、重命名或删除，藏品可以拖动调顺序或“移到…”别的盒子。
 */
export function BoxView({
  box,
  childBoxes: childList,
  cards,
  allBoxes,
  view,
  toolbar,
  flat,
  flatCount,
}: BoxViewProps) {
  const isBox = box.id !== null;
  const filtered = flat !== undefined;
  const [creatingChild, setCreatingChild] = useState(false);

  const items = useBoxItems(box, cards);
  const childBoxes = useChildBoxes(childList);

  const activeCard = items.activeId
    ? items.shown.find((card) => card.id === items.activeId)
    : undefined;
  const activeChildBox = childBoxes.activeId
    ? childBoxes.shown.find((entry) => entry.id === childBoxes.activeId)
    : undefined;

  // 藏品的“移到…”里只有别的盒子（带完整路径）：在自己的盒子里调先后是拖着排
  const moveOptions: MoveOption[] = moveOptionsOf(
    allBoxes.filter((entry) => entry.id !== box.id),
  );
  const hasChildren = childBoxes.shown.length > 0;
  const hasItems = items.shown.length > 0;
  // 没有能挪去的地方、也拖不了、也没有子盒子时，就不放“整理”
  const canArrange = items.sortable || moveOptions.length > 0 || hasChildren;
  const arranging = items.arranging || childBoxes.arranging;
  const active = arranging && !filtered;
  const saving = items.saving || childBoxes.saving;

  const startArranging = () => {
    items.startArranging();
    childBoxes.startArranging();
  };
  const stopArranging = () => {
    items.stopArranging();
    childBoxes.stopArranging();
  };

  const backHref = box.parentId ? boxHref(box.parentId) : "/";
  const subtitle = filtered
    ? `${flatCount ?? 0} 件`
    : hasChildren
      ? `${childBoxes.shown.length} 个子盒${box.totalCount > 0 ? ` · 共 ${box.totalCount} 件` : ""}`
      : `${items.shown.length} 件`;

  return (
    <main className={pageShellClass}>
      <ArrangeBar active={active}>
        <BoxHeading
          id={box.id}
          name={box.name}
          backHref={backHref}
          ancestors={box.ancestors}
          subtitle={subtitle}
          active={active}
          saving={saving}
          canArrange={canArrange}
          filtered={filtered}
          sort={items.sort}
          onSort={items.changeSort}
          onStart={startArranging}
          onStop={stopArranging}
          onNewChild={() => setCreatingChild(true)}
        />
      </ArrangeBar>

      {toolbar}

      {active && <ArrangeHint sort={items.sort} hasChildren={hasChildren} hasItems={hasItems} />}

      {!filtered && (
        <ChildBoxesSection
          parentId={box.id}
          parentName={box.name}
          shown={childBoxes.shown}
          allBoxes={allBoxes}
          active={active}
          withHeading={hasChildren && hasItems}
          creating={creatingChild}
          onCreatingChange={setCreatingChild}
          sensors={childBoxes.sensors}
          activeBox={activeChildBox}
          overlayWidth={childBoxes.overlayWidth}
          onDragStart={childBoxes.handleDragStart}
          onDragEnd={childBoxes.handleDragEnd}
          onDragCancel={childBoxes.handleDragCancel}
          onMove={childBoxes.handleMove}
          onRename={childBoxes.handleRename}
          onDelete={childBoxes.handleDelete}
        />
      )}

      <BoxContent
        flat={flat}
        shown={items.shown}
        hasChildren={hasChildren}
        active={active}
        sortable={items.sortable}
        view={view}
        isBox={isBox}
        moveOptions={moveOptions}
        sensors={items.sensors}
        activeCard={activeCard}
        overlayWidth={items.overlayWidth}
        onMove={items.handleMove}
        onDragStart={items.handleDragStart}
        onDragEnd={items.handleDragEnd}
        onDragCancel={items.handleDragCancel}
      />
    </main>
  );
}

/**
 * 盒子页的页头那一行：标题在左；排序、新建子盒、录入是一组，“整理”在最右边。
 * 电脑上它们都排在标题右边。手机上标题那一行只放得下标题和两颗按钮：录入是一颗加号，和“整理”并排；
 * 排序和“新建子盒”收在“整理”里（和首页的排序一样），点了“整理”才出来，另起一行。表头因此少一行，藏品往上提。
 * 整理时外面那一栏吸在表头下面（见 ArrangeBar）。
 */
function BoxHeading({
  id,
  name,
  backHref,
  ancestors,
  subtitle,
  active,
  saving,
  canArrange,
  filtered,
  sort,
  onSort,
  onStart,
  onStop,
  onNewChild,
}: {
  // 这个盒子的编号。null 是“未装盒”：录入和新建子盒只能在真的盒子里进行
  id: string | null;
  name: string;
  backHref: string;
  ancestors: BoxCrumb[];
  subtitle: string;
  // 正在整理，还有改动没存完
  active: boolean;
  saving: boolean;
  // 放不放“整理”
  canArrange: boolean;
  // 正在搜索、筛选：这时没有自己的顺序，子盒子那一块也不挂载
  filtered: boolean;
  // 这个盒子自己的排序。没有自己顺序的（“未装盒”）是 null
  sort: AreaSort | null;
  onSort: (next: AreaSort) => void;
  onStart: () => void;
  onStop: () => void;
  onNewChild: () => void;
}) {
  const isBox = id !== null;
  return (
    <div className={headingRowClass}>
      {/*
        手机上标题占满剩下的宽度，录入和“整理”跟它同一行，像 App 导航栏右边的那两颗按钮，盒子名太长时截断。
        min-w-0 不能少：不写的话标题那一块最窄也缩到名字的全宽（min-width 是 auto），名字一宽，两颗按钮就被挤到下一行去
      */}
      <PageHeading
        className="max-sm:min-w-0 max-sm:flex-1"
        title={name}
        backHref={backHref}
        breadcrumb={ancestors.length > 0 ? <BoxBreadcrumb ancestors={ancestors} /> : undefined}
        subtitle={subtitle}
      />
      {canArrange && !filtered && (
        <ArrangeButton
          // 电脑上排在最后。手机上平时排在录入后面（order-2）；整理时排在最前，排序那一行换到它下面
          className={cn("sm:order-2", active ? "max-sm:order-1" : "max-sm:order-2")}
          active={active}
          saving={saving}
          onStart={onStart}
          onStop={onStop}
        />
      )}
      <div
        className={cn(
          "order-1 flex flex-wrap items-center gap-1.5 sm:order-1",
          active && "max-sm:order-2 max-sm:w-full",
        )}
      >
        {sort !== null && !filtered && (
          <AreaSortSelect
            name={name}
            sort={sort}
            onChange={onSort}
            // 手机上平时不画，进了“整理”才出来
            wrapperClassName={active ? undefined : "max-sm:hidden"}
          />
        )}
        {/* 筛选时子盒区不挂载，不画“新建子盒”。电脑上整理时没有它（子盒子下面就是编辑它们的那排按钮）；手机上它只在整理时出来 */}
        {isBox && !filtered && (
          <Button
            variant="outline"
            onClick={onNewChild}
            className={active ? "sm:hidden" : "max-sm:hidden"}
          >
            <FolderPlusIcon />
            新建子盒
          </Button>
        )}
        {isBox && !active && (
          <Button asChild className="max-sm:size-11 max-sm:p-0 max-sm:[&_svg]:size-5">
            <Link href={addHref(id)} aria-label="录入">
              <PlusIcon />
              {/* 手机上只画加号，盒子名才放得下；读屏软件照旧念“录入” */}
              <span className="max-sm:hidden">录入</span>
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/** 子盒子页头上的面包屑：从首页一路指到父盒子，每一级点一下都能跳过去。 */
function BoxBreadcrumb({ ancestors }: { ancestors: BoxCrumb[] }) {
  const linkClass =
    "rounded-sm outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";
  return (
    <>
      <Link href="/" className={linkClass}>
        我的盒子
      </Link>
      {ancestors.map((crumb) => (
        <Fragment key={crumb.id}>
          <span aria-hidden="true" className="text-muted-foreground/50">
            /
          </span>
          <Link href={boxHref(crumb.id)} className={linkClass}>
            {crumb.name}
          </Link>
        </Fragment>
      ))}
    </>
  );
}

/** 整理时顶上的那一句：按有没有子盒子和藏品、是不是自动排，如实说怎么操作。 */
function ArrangeHint({
  sort,
  hasChildren,
  hasItems,
}: {
  sort: AreaSort | null;
  hasChildren: boolean;
  hasItems: boolean;
}) {
  const press = useCoarsePointer() ? "长按" : "按住";
  let text: string;
  if (sort === null) {
    text = "用卡片下的“移到…”把藏品放进盒子。";
  } else if (hasChildren && !hasItems) {
    text = `${press}子盒子拖动可以调整顺序；用下面的按钮可以移到别处、重命名或删除。`;
  } else if (sort === "manual") {
    text = hasChildren
      ? `${press}子盒子或卡片拖动可以调整顺序；要挪到别处，用下面的“移到…”。`
      : `${press}卡片拖动可以调整顺序；要挪到别的盒子，用卡片下的“移到…”。`;
  } else {
    text = hasChildren
      ? `${press}子盒子拖动可以调整顺序，下面的按钮可移到别处、重命名或删除；藏品现在按「${AREA_SORT_LABELS[sort]}」排，${press}卡片拖动后会改成「手动排列」，用卡片下的“移到…”可挪到别的盒子。`
      : `这个盒现在按「${AREA_SORT_LABELS[sort]}」排。${press}卡片拖动可以调整顺序，拖了之后就按拖完的顺序排（排序改成「手动排列」）；要挪到别的盒子，用卡片下的“移到…”。`;
  }
  return (
    <p
      role="status"
      className="rounded-2xl bg-gold/10 px-4 py-2.5 text-sm leading-relaxed text-muted-foreground"
    >
      {text}
    </p>
  );
}

/** 盒名旁边的“排序”下拉框：手动排列，或者按最近录入、最近入手、名称排。wrapperClassName 加在包着它的那一层上。 */
function AreaSortSelect({
  name,
  sort,
  onChange,
  wrapperClassName,
}: {
  name: string;
  sort: AreaSort;
  onChange: (next: AreaSort) => void;
  wrapperClassName?: string;
}) {
  return (
    <NativeSelect
      quiet
      aria-label={`${name}的排序`}
      value={sort}
      onChange={(event) => onChange(event.target.value as AreaSort)}
      wrapperClassName={wrapperClassName}
    >
      {AREA_SORTS.map((value) => (
        <option key={value} value={value}>
          {AREA_SORT_LABELS[value]}
        </option>
      ))}
    </NativeSelect>
  );
}
