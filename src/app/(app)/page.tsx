import { Suspense } from "react";
import type { Metadata } from "next";
import { CollectionView } from "@/components/collection-view";
import { ListSkeleton } from "@/components/page-bits";

export const metadata: Metadata = {
  title: "我的藏品",
};

// 统一的网络视图：所有藏品的封面排在整齐的格子里。
export default function GridPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <CollectionView view="grid" searchParams={searchParams} />
    </Suspense>
  );
}
