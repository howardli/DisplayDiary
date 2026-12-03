import { connection } from "next/server";
import type { ReactNode } from "react";
import { listBoxesOverview } from "@/lib/areas/queries";
import { requireSession } from "@/lib/auth";
import { listCategories } from "@/lib/categories/queries";
import { parseFilters, type SearchParams } from "@/lib/items/filters";
import { TemplateSet } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";
import { listItems } from "@/lib/items/queries";
import type { ItemFilters, ItemPage } from "@/lib/items/types";
import { getDefaultSpaceId } from "@/lib/spaces";
import { listUsedTags } from "@/lib/tags/queries";
import { BoxesHome } from "@/components/boxes/boxes-home";
import { FilterBar } from "@/components/filter-bar";
import { EmptyCollection } from "@/components/item-card";
import { ItemGrid } from "@/components/item-grid";
import { ItemShelf } from "@/components/item-shelf";
import { Pagination, pageShellClass } from "@/components/page-bits";

/**
 * 搜索和筛选那一行，标题在左边。电脑上标题看得见；手机上只留给读屏软件，
 * 顶上的“小物盒”已经说明了在哪儿，这一行只放搜东西的。
 */
export function CollectionTop({ title, toolbar }: { title: string; toolbar: ReactNode }) {
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <h1 className="max-sm:sr-only shrink-0 font-serif text-2xl leading-tight font-medium tracking-wide sm:text-[1.75rem]">
        {title}
      </h1>
      {toolbar}
    </div>
  );
}

/** 是不是在搜索或者筛选。只选了排序、翻到了别的页不算。 */
export const isFiltered = (filters: ItemFilters): boolean =>
  Boolean(filters.q || filters.category || filters.tag || filters.format || filters.attributes.length > 0);

/**
 * 读出这一页的筛选条件。类别和标签要对着这个空间能用的清单来认，模板里的字段要对着模板来认，
 * 所以先把这三样查出来。调用方已经认过登录了。
 */
export async function readFilters(spaceId: string, params: SearchParams) {
  const [categories, templates, tags] = await Promise.all([
    listCategories(spaceId),
    listTemplates(spaceId),
    listUsedTags(spaceId),
  ]);
  const filters = parseFilters(params, categories, new TemplateSet(templates));
  return { categories, tags, filters, filtered: isFiltered(filters) };
}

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

/**
 * 首页和陈列架。
 * 首页平时是一个个盒子，搜索、筛选时是跨所有盒子的一个平铺列表；陈列架也是平铺的。
 * 调用方要把它放在 Suspense 边界里面。
 */
export async function CollectionView({
  view,
  searchParams,
}: {
  view: "grid" | "shelf";
  searchParams: Promise<SearchParams>;
}) {
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();

  const spaceId = await getDefaultSpaceId();
  const params = await searchParams;
  const { categories, tags, filters, filtered } = await readFilters(spaceId, params);
  const options = { categories, tags };

  // ---------- 陈列架：跨所有盒子的一个平铺列表 ----------
  if (view === "shelf") {
    const page = await listItems(spaceId, filters);
    return (
      <main className={pageShellClass}>
        <CollectionTop
          title="陈列架"
          toolbar={
            <FilterBar
              view={view}
              viewMode="pages"
              filters={filters}
              total={page.total}
              {...options}
            />
          }
        />
        <FlatList
          view="shelf"
          page={page}
          filtered={filtered}
          basePath="/shelf"
          params={params}
        />
      </main>
    );
  }

  // ---------- 首页 ----------
  // 平时是一个个盒子；搜索、筛选时是跨所有盒子的一个平铺列表，这时不用查盒子。
  // 两种情况都放在 BoxesHome 这一个壳里：搜索那一行在两种情况下是同一个，在里面改了条件、
  // 下面换了一种样子，开着的那一块不会重新画一遍，筛选的面板也就不会自己关掉
  const [overview, page] = await Promise.all([
    filtered ? null : listBoxesOverview(spaceId, filters.sort),
    filtered ? listItems(spaceId, filters) : null,
  ]);

  // 一件藏品都没有、也没有盒子：显示“还没有藏品”。没什么可搜的，搜索和筛选也不放
  if (overview && overview.total === 0 && overview.boxes.length === 0) {
    return (
      <main className={pageShellClass}>
        <h1 className="sr-only">我的盒子</h1>
        <EmptyCollection filtered={false} createHref="/add" />
      </main>
    );
  }

  return (
    <main className={pageShellClass}>
      <BoxesHome
        title={page ? "我的藏品" : "我的盒子"}
        boxes={overview?.boxes ?? []}
        unassigned={overview?.unassigned ?? { count: 0, preview: [] }}
        categories={categories.map((category) => ({ id: category.id, label: category.name }))}
        toolbar={
          <FilterBar
            view="grid"
            viewMode="pages"
            filters={filters}
            total={page?.total ?? overview?.total ?? 0}
            {...options}
          />
        }
        flat={
          page ? (
            <FlatList view="grid" page={page} filtered basePath="/" params={params} />
          ) : undefined
        }
      />
    </main>
  );
}
