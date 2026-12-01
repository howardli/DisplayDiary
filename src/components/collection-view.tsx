import { connection } from "next/server";
import type { AreaSort } from "@/lib/areas/order";
import { getDisplayBoard } from "@/lib/areas/queries";
import { requireSession } from "@/lib/auth";
import { listCategories } from "@/lib/categories/queries";
import { parseFilters, type SearchParams } from "@/lib/items/filters";
import { TemplateSet } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";
import { listItems } from "@/lib/items/queries";
import type { ItemCard } from "@/lib/items/types";
import { getDefaultSpaceId } from "@/lib/spaces";
import { listUsedTags } from "@/lib/tags/queries";
import { DisplayBoard, type BoardCard, type BoardSection } from "@/components/display-board/display-board";
import { FilterBar } from "@/components/filter-bar";
import { EmptyCollection, ItemCard as Card } from "@/components/item-card";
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

  const spaceId = await getDefaultSpaceId();
  // 筛选条件里的类别和标签要对着这个空间能用的清单来认，模板里的字段要对着模板来认
  const [categories, templates, tags] = await Promise.all([
    listCategories(spaceId),
    listTemplates(spaceId),
    listUsedTags(spaceId),
  ]);
  const params = await searchParams;
  const filters = parseFilters(params, categories, new TemplateSet(templates));
  const filtered = Boolean(
    filters.q || filters.category || filters.tag || filters.format || filters.attributes.length > 0,
  );
  const title = view === "grid" ? "我的藏品" : "陈列架";
  const options = { categories, tags };

  // ---------- 搜索或者筛选时：跨所有区的一个平铺列表 ----------
  if (filtered) {
    const page = await listItems(spaceId, filters);
    return (
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
        <PageHeading title={title} />
        <FilterBar view={view} filters={filters} total={page.total} {...options} />
        {view === "grid" ? (
          <ItemGrid items={page.items} filtered />
        ) : (
          <ItemShelf items={page.items} filtered />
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

  // ---------- 平时：按展示区依次显示 ----------
  const board = await getDisplayBoard(spaceId, filters.sort);

  // 一件藏品都没有、也没有展示区：显示“还没有藏品”
  if (board.total === 0 && board.areas.length === 0) {
    return (
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
        <PageHeading title={title} />
        <FilterBar view={view} filters={filters} total={0} {...options} />
        <EmptyCollection filtered={false} createHref="/add" />
      </main>
    );
  }

  // 每张卡片准备两种样子：当前视图下的，以及网格样式的（整理时统一用网格）
  const toBoardCard = (item: ItemCard): BoardCard => {
    const tile = <Card item={item} />;
    return {
      id: item.id,
      tile,
      node: view === "shelf" ? <Card item={item} variant="shelf" /> : tile,
    };
  };

  const sections: BoardSection[] = [
    ...board.areas.map((area) => ({
      id: area.id as string | null,
      name: area.name,
      sort: area.sort as AreaSort | null,
      cards: area.items.map(toBoardCard),
    })),
    // 未归类放在最后，它跟着顶上的“排序”走，没有自己的
    { id: null, name: "未归类", sort: null, cards: board.unassigned.map(toBoardCard) },
  ];

  return (
    <DisplayBoard
      view={view}
      title={title}
      sections={sections}
      categories={categories.map((category) => ({ id: category.id, label: category.name }))}
      toolbar={<FilterBar view={view} filters={filters} total={board.total} {...options} />}
    />
  );
}
