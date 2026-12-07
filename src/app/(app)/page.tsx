import { Suspense } from "react";
import type { Metadata } from "next";
import { CollectionView } from "@/app/(app)/_views/collection-view";
import { BoxesSkeleton } from "@/components/shared/page-bits";

export const metadata: Metadata = {
  title: "我的盒子",
};

// 首页：一个个盒子，点开就是里面的东西。搜索或者筛选时是跨所有盒子的平铺列表。
export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<BoxesSkeleton />}>
      <CollectionView view="grid" searchParams={searchParams} />
    </Suspense>
  );
}
