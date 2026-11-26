import type { ItemCard as ItemCardData } from "@/lib/items/types";
import { EmptyCollection, ItemCard } from "@/components/item-card";

/**
 * 陈列架视图：卡片按行排开，每一行下面一条搁板，整体带一点透视。
 * 每个格子自带一段和格子同宽的搁板，相邻的格子接起来就是一条。
 */
export function ItemShelf({
  items,
  filtered,
}: {
  items: ItemCardData[];
  filtered: boolean;
}) {
  if (items.length === 0) {
    return <EmptyCollection filtered={filtered} createHref="/items/new" />;
  }
  return (
    // 背景当成一面墙，搁板立在前面
    <div className="perspective-[2600px] rounded-xl bg-gradient-to-b from-muted/60 to-transparent px-2 py-8">
      <div className="transform-3d rotate-x-5 origin-top">
        <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {items.map((item) => (
            <li
              key={item.id}
              className="relative flex flex-col px-1.5 pb-7"
            >
              <ItemCard item={item} variant="shelf" />
              {/* 搁板的正面 */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-[4.25rem] z-10 h-2.5 rounded-[2px] bg-gradient-to-b from-[#a07a52] via-[#7d5b3a] to-[#5a3f27] shadow-[0_8px_14px_rgba(0,0,0,0.5)]"
              />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
