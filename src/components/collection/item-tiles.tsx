import type { ItemCard } from "@/lib/items/types";
import { planRow } from "@/lib/images/layout";
import { ShelfGrid, TileGrid } from "./card-layouts";
import { EmptyCollection, ItemCard as Card } from "./item-card";

/**
 * 一页卡片，按网格（grid）或者陈列架（shelf）排。
 * 这一行里栏位的形状按这一页的卡片来定，每张卡片都按它画自己的栏位（见 planRow）。
 */
export function ItemTiles({
  view,
  items,
  filtered,
}: {
  view: "grid" | "shelf";
  items: ItemCard[];
  // 空着时说明是“没有符合条件的藏品”还是“还没有藏品”
  filtered: boolean;
}) {
  if (items.length === 0) return <EmptyCollection filtered={filtered} />;
  const plan = planRow(items);
  const shelf = view === "shelf";
  // 陈列架上的卡片不带底色，卡片外面（li 上）左右各留一点
  const Grid = shelf ? ShelfGrid : TileGrid;
  return (
    <Grid plan={plan}>
      {items.map((item) => (
        <li key={item.id} className={shelf ? "px-2" : undefined}>
          <Card item={item} slot={plan.ratio} variant={shelf ? "shelf" : "tile"} />
        </li>
      ))}
    </Grid>
  );
}
