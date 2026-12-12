"use client";

// 盒子页面里的藏品区（见 box-page.tsx）：平时按网格或者陈列架排着；整理时每张卡片下面带“移到…”，
// 有自己顺序的盒子（手动排的、自动排的）还能按住整张卡片拖着排。搜索、筛选时换成外面给的平铺列表。
import type { ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy } from "@dnd-kit/sortable";
import { planRow } from "@/lib/images/layout";
import { ShelfGrid, TileGrid } from "@/components/shared/card-layouts";
import { DraggedTile } from "./arrange-bits";
import type { MoveOption } from "./box-moves";
import { MoveableCard, SortableCard } from "./sortable-card";
import type { Sensors } from "./use-arranging";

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

/**
 * 盒子里的藏品区：搜索、筛选时是平铺的列表（flat）；
 * 空盒子（既没子盒子也没藏品）是一句说明；有子盒子但没有直接藏品时不占位；
 * 平时按网格或者陈列架排着；整理时卡片下带“移到…”，有自己顺序的盒子还能拖着排。
 */
export function BoxContent({
  flat,
  shown,
  hasChildren = false,
  active,
  sortable,
  view,
  isBox,
  moveOptions,
  sensors,
  activeCard,
  overlayWidth,
  onMove,
  onDragStart,
  onDragEnd,
  onDragCancel,
}: {
  // 搜索、筛选时下面是平铺的列表（见 flat），没有排好的卡片可整理
  flat?: ReactNode;
  shown: BoxCard[];
  // 上面有没有子盒子：有子盒子时这里空着不显示“这个盒还是空的”，有藏品时加一行小标题区分
  hasChildren?: boolean;
  // 正在整理
  active: boolean;
  // 能不能拖着排顺序：有自己顺序的盒子才能（手动排的、自动排的都算），未装盒不能
  sortable: boolean;
  view: "grid" | "shelf";
  // 是不是一个真的盒子（不是“未装盒”）
  isBox: boolean;
  moveOptions: MoveOption[];
  sensors: Sensors;
  // 正拖着的那个
  activeCard: BoxCard | undefined;
  overlayWidth: number | undefined;
  // 选了卡片下“移到…”里的一项
  onMove: (cardId: string, target: string) => void;
  onDragStart: (event: DragStartEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
  onDragCancel: () => void;
}) {
  const plan = planRow(shown);
  let content: ReactNode;
  if (flat !== undefined) {
    return flat;
  } else if (shown.length === 0) {
    if (hasChildren) return null;
    return (
      <p className="flex min-h-32 items-center justify-center rounded-3xl bg-foreground/[0.03] px-6 text-center text-sm leading-relaxed text-muted-foreground">
        {isBox
          ? "这个盒还是空的。点“录入”把东西放进来，或点“新建子盒”在里面再分一层；别的盒子里的东西，整理时用“移到…”挪过来。"
          : "没有还没装盒的藏品。"}
      </p>
    );
  } else if (active && sortable) {
    content = (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <SortableContext items={shown.map((card) => card.id)} strategy={rectSortingStrategy}>
          <TileGrid plan={plan}>
            {shown.map((card) => (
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
        <DragOverlay dropAnimation={{ duration: 160 }}>
          {activeCard && <DraggedTile width={overlayWidth}>{activeCard.tile}</DraggedTile>}
        </DragOverlay>
      </DndContext>
    );
  } else if (active) {
    // 未装盒没有自己的顺序，位置说了不算，只有“移到…”
    content = (
      <TileGrid plan={plan}>
        {shown.map((card) => (
          <MoveableCard
            key={card.id}
            moveOptions={moveOptions}
            onMove={(target) => onMove(card.id, target)}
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

  if (!hasChildren) return content;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="label-caps">藏品</h2>
      {content}
    </section>
  );
}
