// 平铺的一页卡片（首页搜索时、陈列架、盒子里筛选出来的结果），下面是分页。见 app/(app)/_views/collection-view.tsx。
import type { SearchParams } from "@/lib/items/filters";
import type { ItemPage } from "@/lib/items/types";
import { ItemGrid } from "./item-grid";
import { ItemShelf } from "./item-shelf";
import { Pagination } from "@/components/shared/page-bits";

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
  return (
    <>
      {view === "grid" ? (
        <ItemGrid items={page.items} filtered={filtered} />
      ) : (
        <ItemShelf items={page.items} filtered={filtered} />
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
