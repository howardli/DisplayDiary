// 平铺的一页卡片（首页搜索时、陈列架、盒子里筛选出来的结果），下面是分页。见 app/(app)/_views/collection-view.tsx。
import type { SearchParams } from "@/lib/core/url";
import type { ItemCard, ItemPage } from "@/lib/items/types";
import { planRow } from "@/lib/images/layout";
import { Pagination } from "@/components/shared/page-bits";
import { ShelfGrid, TileGrid } from "@/components/shared/card-layouts";
import { EmptyCollection, ItemCard as Card, hasCardMeta } from "./item-card";

/** 平铺的一页卡片，下面是分页。陈列架、搜索结果、盒子里的筛选结果都是它。 */
export function FlatList({
  view,
  page,
  filtered,
  basePath,
  params,
}: {
  view: "grid" | "shelf";
  page: ItemPage;
  // 空着时说明是“没有符合条件的藏品”还是“还没有藏品”
  filtered: boolean;
  basePath: string;
  params: SearchParams;
}) {
  const items = page.items;
  return (
    <>
      {items.length === 0 ? (
        <EmptyCollection filtered={filtered} />
      ) : (
        <Tiles view={view} items={items} />
      )}
      <Pagination
        basePath={basePath}
        params={params}
        page={page.page}
        pageCount={page.pageCount}
      />
    </>
  );
}

/**
 * 一页卡片，按网格（grid）或者陈列架（shelf）排。
 * 这一行里栏位的形状按这一页的卡片来定，每张卡片都按它画自己的栏位（见 planRow）。
 */
function Tiles({ view, items }: { view: "grid" | "shelf"; items: ItemCard[] }) {
  const plan = planRow(items);
  const showMeta = items.some(hasCardMeta);
  const shelf = view === "shelf";
  // 陈列架上的卡片不带底色，卡片外面（li 上）左右各留一点
  const Grid = shelf ? ShelfGrid : TileGrid;
  return (
    <Grid plan={plan}>
      {items.map((item) => (
        <li key={item.id} className={shelf ? "px-2" : undefined}>
          <Card item={item} row={plan} variant={shelf ? "shelf" : "tile"} showMeta={showMeta} />
        </li>
      ))}
    </Grid>
  );
}
