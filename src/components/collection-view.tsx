import { connection } from "next/server";
import type { ReactNode } from "react";
import type { AreaSort } from "@/lib/areas/order";
import { getDisplayBoard } from "@/lib/areas/queries";
import { requireSession } from "@/lib/auth";
import { listCategories } from "@/lib/categories/queries";
import { parseFilters, type SearchParams } from "@/lib/items/filters";
import { planRow } from "@/lib/images/layout";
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
import { Pagination, pageShellClass } from "@/components/page-bits";

/**
 * 搜索和筛选那一行，标题在左边。电脑上标题看得见；手机上只留给读屏软件，
 * 顶上的“陈列日记”已经说明了在哪儿，这一行只放搜东西的。
 * 平时和筛选时的版式不一样，但这一行总在同一个位置：筛选面板开着的时候改条件，它不会跟着关掉。
 */
function CollectionTop({ title, toolbar }: { title: string; toolbar: ReactNode }) {
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <h1 className="max-sm:sr-only shrink-0 font-serif text-2xl leading-tight font-medium tracking-wide sm:text-[1.75rem]">
        {title}
      </h1>
      {toolbar}
    </div>
  );
}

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
      <main className={pageShellClass}>
        <CollectionTop
          title={title}
          toolbar={<FilterBar view={view} filters={filters} total={page.total} {...options} />}
        />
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

  // 一件藏品都没有、也没有展示区：显示“还没有藏品”。没什么可搜的，搜索和筛选也不放
  if (board.total === 0 && board.areas.length === 0) {
    return (
      <main className={pageShellClass}>
        <h1 className="sr-only">{title}</h1>
        <EmptyCollection filtered={false} createHref="/add" />
      </main>
    );
  }

  // 每张卡片准备两种样子：当前视图下的，以及整理时用的网格样式（那时卡片下面多一行控件，窄的卡片要留够宽度）。
  // 卡片上的栏位要用它所在那一行的形状：一个区里的栏位都一样大
  const toBoardCard = (item: ItemCard, slot: number): BoardCard => {
    const grid = <Card item={item} slot={slot} />;
    return {
      id: item.id,
      tile: <Card item={item} slot={slot} arranged />,
      node: view === "shelf" ? <Card item={item} slot={slot} variant="shelf" /> : grid,
      slot: item.slot,
    };
  };
  // 一个区里的卡片，连同它们那一行栏位的形状
  const cardsOf = (items: ItemCard[]) => {
    const { ratio } = planRow(items);
    return items.map((item) => toBoardCard(item, ratio));
  };

  const sections: BoardSection[] = [
    ...board.areas.map((area) => ({
      id: area.id as string | null,
      name: area.name,
      sort: area.sort as AreaSort | null,
      cards: cardsOf(area.items),
    })),
    // 未归类放在最后，它跟着顶上的“排序”走，没有自己的
    { id: null, name: "未归类", sort: null, cards: cardsOf(board.unassigned) },
  ];

  return (
    <main className={pageShellClass}>
      <CollectionTop
        title={title}
        toolbar={<FilterBar view={view} filters={filters} total={board.total} {...options} />}
      />
      <DisplayBoard
        view={view}
        sections={sections}
        categories={categories.map((category) => ({ id: category.id, label: category.name }))}
      />
    </main>
  );
}
