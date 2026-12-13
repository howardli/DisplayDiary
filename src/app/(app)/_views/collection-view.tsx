// 首页和陈列架这两个页面的内容。服务器组件：在这里读数据，再把界面组件拼起来。
// 界面本身在 components/boxes（首页的盒子）、components/collection（平铺的卡片、搜索和筛选）。
import { listBoxesOverview } from "@/lib/areas/queries";
import type { SearchParams } from "@/lib/core/url";
import { readFilters } from "@/lib/items/queries/filters";
import { listItems } from "@/lib/items/queries/cards";
import { requestSpace } from "@/lib/spaces/guard";
import { BoxesHome } from "@/components/boxes/boxes-home";
import { FilterBar } from "@/components/collection/filter-bar";
import { FlatList } from "@/components/collection/flat-list";
import { CollectionTop, pageShellClass } from "@/components/shared/page-bits";

/**
 * 首页和陈列架。
 * 首页平时是一个个盒子，搜索、筛选时是跨所有盒子的一个平铺列表；陈列架也是平铺的。
 * 调用方要把它放在 PageContent 里面（见 page-bits.tsx）。
 */
export async function CollectionView({
  view,
  searchParams,
}: {
  view: "grid" | "shelf";
  searchParams: Promise<SearchParams>;
}) {
  const spaceId = await requestSpace();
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

  // 一件藏品都没有、也没有盒子时也一样渲染：让人先建盒子（BoxesHome 里写着）
  const total = page?.total ?? overview?.total ?? 0;

  return (
    <main className={pageShellClass}>
      <BoxesHome
        title={page ? "我的藏品" : "我的盒子"}
        boxes={overview?.boxes ?? []}
        allBoxes={overview?.allBoxes ?? []}
        boxSort={overview?.boxSort}
        unassigned={overview?.unassigned ?? { count: 0, preview: [] }}
        categories={categories.map((category) => ({ id: category.id, label: category.name }))}
        // 一件藏品都没有、也没在搜索筛选时，没什么可搜的，搜索和筛选就不放
        toolbar={
          filtered || total > 0 ? (
            <FilterBar view="grid" viewMode="pages" filters={filters} total={total} {...options} />
          ) : null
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