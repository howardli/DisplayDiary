import type { ItemCard as ItemCardData } from "@/lib/items/types";
import { EmptyCollection, ItemCard } from "@/components/item-card";

/**
 * 陈列架视图：卡片按行排开，每一行下面一条搁板，整体带一点透视。
 * 每个格子左右不留缝，卡片自己带一条搁板，相邻的搁板接起来就是一整条。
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
    <div className="perspective-[3200px] rounded-xl bg-gradient-to-b from-muted/50 to-transparent px-2 py-8">
      <div className="transform-3d rotate-x-4 origin-top">
        <ul className="grid grid-cols-3 gap-y-10 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {items.map((item) => (
            <li key={item.id} className="px-2">
              <ItemCard item={item} variant="shelf" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
