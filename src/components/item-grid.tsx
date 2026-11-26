import type { ItemCard as ItemCardData } from "@/lib/items/types";
import { EmptyCollection, ItemCard } from "@/components/item-card";

/** 网格视图：等大的卡片排成整齐的格子。 */
export function ItemGrid({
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
    <ul className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
      {items.map((item) => (
        <li key={item.id}>
          <ItemCard item={item} />
        </li>
      ))}
    </ul>
  );
}
