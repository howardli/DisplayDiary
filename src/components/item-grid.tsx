import type { ItemCard } from "@/lib/items/types";
import { TileGrid } from "@/components/card-layouts";
import { EmptyCollection, ItemCard as Card } from "@/components/item-card";

/** 网格视图：全部藏品的卡片排在整齐的格子里。 */
export function ItemGrid({
  items,
  filtered,
}: {
  items: ItemCard[];
  filtered: boolean;
}) {
  if (items.length === 0) {
    return <EmptyCollection filtered={filtered} createHref="/items/new" />;
  }
  return (
    <TileGrid>
      {items.map((item) => (
        <li key={item.id}>
          <Card item={item} />
        </li>
      ))}
    </TileGrid>
  );
}
