import type { Metadata } from "next";
import { CollectionView } from "@/app/(app)/_views/collection-view";
import { ListSkeleton, PageContent } from "@/components/shared/page-bits";

export const metadata: Metadata = {
  title: "陈列架",
};

// 陈列架：所有藏品的封面排在一条条搁板上，带一点透视。不分盒子，一眼看全。
export default function ShelfPage({ searchParams }: PageProps<"/shelf">) {
  return (
    <PageContent fallback={<ListSkeleton />}>
      <CollectionView view="shelf" searchParams={searchParams} />
    </PageContent>
  );
}
