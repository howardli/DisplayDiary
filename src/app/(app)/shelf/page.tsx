import { Suspense } from "react";
import type { Metadata } from "next";
import { CollectionView } from "@/components/collection-view";
import { ListSkeleton } from "@/components/page-bits";

export const metadata: Metadata = {
  title: "陈列架",
};

// 陈列架视图：同样的卡片排在一条条搁板上，带一点透视。
export default function ShelfPage({ searchParams }: PageProps<"/shelf">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <CollectionView view="shelf" searchParams={searchParams} />
    </Suspense>
  );
}
