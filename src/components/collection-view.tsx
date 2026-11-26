import { connection } from "next/server";
import { requireSession } from "@/lib/auth";
import { parseFilters, type SearchParams } from "@/lib/items/filters";
import { listItems } from "@/lib/items/queries";
import { getDefaultSpaceId } from "@/lib/spaces";
import { FilterBar } from "@/components/filter-bar";
import { ItemGrid } from "@/components/item-grid";
import { ItemShelf } from "@/components/item-shelf";
import { PageHeading, Pagination } from "@/components/page-bits";

// 网格和陈列架显示的是同一份数据，只是排法不同，所以共用这一段。
export async function CollectionView({
  view,
  searchParams,
}: {
  view: "grid" | "shelf";
  searchParams: Promise<SearchParams>;
}) {
  // 调用方要把它放在 Suspense 边界里面。
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();

  const params = await searchParams;
  const filters = parseFilters(params);
  const page = await listItems(await getDefaultSpaceId(), filters);
  const filtered = Boolean(
    filters.q || filters.category || filters.format || filters.attributes.length > 0,
  );

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6">
      <PageHeading title={view === "grid" ? "我的藏品" : "陈列架"} />
      <FilterBar view={view} filters={filters} total={page.total} />
      {view === "grid" ? (
        <ItemGrid items={page.items} filtered={filtered} />
      ) : (
        <ItemShelf items={page.items} filtered={filtered} />
      )}
      <Pagination
        basePath={view === "grid" ? "/" : "/shelf"}
        params={params}
        page={page.page}
        pageCount={page.pageCount}
      />
    </main>
  );
}
