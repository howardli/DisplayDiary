import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BOX_ID, UNASSIGNED_ID, boxHref } from "@/lib/areas/links";
import { getBox, getUnassigned, listAreas } from "@/lib/areas/queries";
import { planRow } from "@/lib/images/layout";
import { firstParam, type SearchParams } from "@/lib/core/url";
import { requestSpace } from "@/lib/spaces/guard";
import type { BoxCard } from "@/components/boxes/box-content";
import { BoxView } from "@/components/boxes/box-page";
import { FilterBar } from "@/components/collection/filter-bar";
import { FlatList } from "@/components/collection/flat-list";
import { readFilters } from "@/lib/items/queries/filters";
import { ItemCard as Card, hasCardMeta } from "@/components/collection/item-card";
import { ListSkeleton, PageContent } from "@/components/shared/page-bits";
import { listItems } from "@/lib/items/queries/cards";

export const metadata: Metadata = {
  title: "盒子",
};

// 一个盒子的页面：里面的子盒子（如果有）和藏品的卡片。点开首页的盒子或父盒子里的子盒子来到这里。
export default function BoxPage({
  params,
  searchParams,
}: PageProps<"/boxes/[id]">) {
  return (
    <PageContent fallback={<ListSkeleton />}>
      <BoxContent params={params} searchParams={searchParams} />
    </PageContent>
  );
}

// 网址上的编号不是盒子的编号（见 BOX_ID）、也不是“未装盒”那个固定的名字，就不用去查了
async function BoxContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const spaceId = await requestSpace();
  const { id } = await params;

  // 未装盒在网址上是一个固定的名字，别的都是盒子的编号
  const unassigned = id === UNASSIGNED_ID;
  if (!unassigned && !BOX_ID.test(id)) notFound();

  const search = await searchParams;
  const { categories, tags, filters, filtered } = await readFilters(spaceId, search);
  const options = { categories, tags };

  const box = unassigned ? null : await getBox(spaceId, id);
  if (!unassigned && !box) notFound();
  const allBoxes = box ? box.allBoxes : await listAreas(spaceId);

  // 未装盒没有自己的名字、父盒和排序：名字写死，跟着顶上的“排序”走
  const current = {
    id: box?.id ?? null,
    name: box?.name ?? "未装盒",
    parentId: box?.parentId ?? null,
    sort: box?.sort ?? null,
    ancestors: box?.ancestors ?? [],
    totalCount: box?.totalCount ?? 0,
  };
  // 盒子里有两种排法：网格和陈列架，记在网址上
  const view = firstParam(search.view) === "shelf" ? "shelf" : "grid";

  // 搜索、筛选时覆盖当前盒子及所有子盒子；平时展示直接子盒子和直接放在里面的藏品。
  const page = filtered ? await listItems(spaceId, filters, box ? box.subtreeIds : null) : null;
  const items = page ? [] : box ? box.items : await getUnassigned(spaceId, filters.sort);

  // 每张卡片准备两种样子：当前视图下的，以及整理时用的网格样式（那时卡片下面多一行控件，窄的卡片要留够宽度）。
  // 卡片上的栏位要用它所在那一行的形状：一个盒子里的栏位都一样大；次要信息行也按整盒统一决定，保证整盒卡片完全对齐
  const row = planRow(items);
  const showMeta = items.some(hasCardMeta);
  const cards: BoxCard[] = items.map((item) => ({
    id: item.id,
    tile: <Card item={item} row={row} arranged showMeta={showMeta} />,
    node:
      view === "shelf" ? (
        <Card item={item} row={row} variant="shelf" showMeta={showMeta} />
      ) : (
        <Card item={item} row={row} showMeta={showMeta} />
      ),
    slot: item.slot,
  }));

  return (
    <BoxView
      box={current}
      childBoxes={box?.children ?? []}
      allBoxes={allBoxes}
      cards={cards}
      view={view}
      toolbar={
        // key 不是为了排序，是免得开发模式下 React 误报“列表项缺少 key”：来由见 src/app/(app)/_views/collection-view.tsx
        <FilterBar
          key="toolbar"
          view={view}
          viewMode="inPlace"
          filters={filters}
          total={page?.total ?? (box ? box.totalCount : items.length)}
          {...options}
        />
      }
      flatCount={page?.total}
      flat={
        page ? (
          <FlatList
            view={view}
            page={page}
            filtered
            basePath={boxHref(current.id)}
            params={search}
          />
        ) : undefined
      }
    />
  );
}
