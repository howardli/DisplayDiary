import type { ItemCard } from "@/lib/items/types";
import { planRow } from "@/lib/images/layout";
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
  // 这一行里栏位的形状，每张卡片都按它画自己的栏位
  const plan = planRow(items);
  return (
    <ShelfGrid plan={plan}>
      {items.map((item) => (
        <li key={item.id} className="px-2">
          <Card item={item} slot={plan.ratio} variant="shelf" />
        </li>
      ))}
    </ShelfGrid>
  );
}
