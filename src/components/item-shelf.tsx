import type { ItemCard } from "@/lib/items/types";
import { ShelfGrid } from "@/components/card-layouts";
import { EmptyCollection, ItemCard as Card } from "@/components/item-card";

/** 陈列架视图：同样的卡片排在一条条搁板上，带一点透视。 */
export function ItemShelf({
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
    <ShelfGrid>
      {items.map((item) => (
        <li key={item.id} className="px-2">
          <Card item={item} variant="shelf" />
        </li>
      ))}
    </ShelfGrid>
  );
}
