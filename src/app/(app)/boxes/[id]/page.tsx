import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { UNASSIGNED_ID, boxHref } from "@/lib/areas/links";
import { getBox, getUnassigned, listAreas } from "@/lib/areas/queries";
import { requireSession } from "@/lib/auth";
import { planRow } from "@/lib/images/layout";
import type { SearchParams } from "@/lib/items/filters";
import { listItems } from "@/lib/items/queries";
import { getDefaultSpaceId } from "@/lib/spaces";
import { BoxView, type BoxCard } from "@/components/boxes/box-page";
import { FilterBar } from "@/components/filter-bar";
import { FlatList, readFilters } from "@/components/collection-view";
import { ItemCard as Card } from "@/components/item-card";
import { ListSkeleton } from "@/components/page-bits";

export const metadata: Metadata = {
  title: "盒子",
};

// 一个盒子的页面：里面藏品的卡片。点开首页的盒子来到这里。
export default function BoxPage({
  params,
  searchParams,
}: PageProps<"/boxes/[id]">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <BoxContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

// 盒子的编号都是 uuid。网址上不是这个样子的（除了“未装盒”那个固定的名字）就不用去查了
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function BoxContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();
  const spaceId = await getDefaultSpaceId();
  const { id } = await params;

  // 未装盒在网址上是一个固定的名字，别的都是盒子的编号
  const unassigned = id === UNASSIGNED_ID;
  if (!unassigned && !UUID.test(id)) notFound();

  const search = await searchParams;
  const { categories, tags, filters, filtered } = await readFilters(spaceId, search);
  const options = { categories, tags };

  const [box, allBoxes] = unassigned
    ? [null, await listAreas(spaceId)]
    : await Promise.all([getBox(spaceId, id), listAreas(spaceId)]);
  if (!unassigned && !box) notFound();

  // 未装盒没有自己的名字和排序：名字写死，跟着顶上的“排序”走
  const current = { id: box?.id ?? null, name: box?.name ?? "未装盒", sort: box?.sort ?? null };
  // 盒子里有两种排法：网格和陈列架，记在网址上
  const view = first(search.view) === "shelf" ? "shelf" : "grid";

  // 搜索、筛选时下面是只在这个盒子里找的一个平铺列表；平时是这个盒子里的全部卡片，按盒子自己定的方式排。
  // 两种都交给 BoxView，放在同一个壳里：搜索那一行是同一个，在里面改了条件、下面换了一种样子，
  // 开着的那一块不会重新画一遍，筛选的面板也就不会自己关掉
  const page = filtered ? await listItems(spaceId, filters, current.id) : null;
  const items = page ? [] : box ? box.items : await getUnassigned(spaceId, filters.sort);

  // 每张卡片准备两种样子：当前视图下的，以及整理时用的网格样式（那时卡片下面多一行控件，窄的卡片要留够宽度）。
  // 卡片上的栏位要用它所在那一行的形状：一个盒子里的栏位都一样大
  const { ratio } = planRow(items);
  const cards: BoxCard[] = items.map((item) => ({
    id: item.id,
    tile: <Card item={item} slot={ratio} arranged />,
    node:
      view === "shelf" ? (
        <Card item={item} slot={ratio} variant="shelf" />
      ) : (
        <Card item={item} slot={ratio} />
      ),
    slot: item.slot,
  }));

  return (
    <BoxView
      box={current}
      cards={cards}
      // “移到…”里列的是别的盒子
      others={allBoxes
        .filter((entry) => entry.id !== current.id)
        .map((entry) => ({ id: entry.id, name: entry.name }))}
      view={view}
      toolbar={
        <FilterBar
          view={view}
          viewMode="inPlace"
          filters={filters}
          total={page?.total ?? items.length}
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
