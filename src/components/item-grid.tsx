import type { ItemCard } from "@/lib/items/types";
import { planRow } from "@/lib/images/layout";
import { TileGrid } from "@/components/card-layouts";
import { EmptyCollection, ItemCard as Card } from "@/components/item-card";

/** 网格视图：全部藏品的卡片排在整齐的行里。 */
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
  // 这一行里栏位的形状，每张卡片都按它画自己的栏位
  const plan = planRow(items);
  return (
    <TileGrid plan={plan}>
      {items.map((item) => (
        <li key={item.id}>
          <Card item={item} slot={plan.ratio} />
        </li>
      ))}
    </TileGrid>
  );
}
