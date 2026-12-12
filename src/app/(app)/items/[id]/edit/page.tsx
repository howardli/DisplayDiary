import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { saveItemAction } from "@/lib/items/actions";
import { ItemForm } from "@/components/item-form/item-form";
import { FormSkeleton, PageHeading } from "@/components/shared/page-bits";
import { listAreas } from "@/lib/areas/queries";
import { listAllCategories } from "@/lib/categories/queries";
import { isUuid } from "@/lib/core/text";
import { requestSpace } from "@/lib/spaces/guard";
import { listTemplates } from "@/lib/templates/queries";
import { listUsedTags } from "@/lib/tags/queries";
import { getItemDetail } from "@/lib/items/queries/detail";
import { initialFromDetail } from "@/components/item-form/form-initial";

export const metadata: Metadata = {
  title: "编辑藏品",
};

// 修改一个藏品，用的还是录入的那张表单。
export default function EditItemPage({ params }: PageProps<"/items/[id]/edit">) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <EditItemContent params={params} />
    </Suspense>
  );
}

async function EditItemContent({ params }: { params: Promise<{ id: string }> }) {
  const spaceId = await requestSpace();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [detail, areas, categories, templates, tags] = await Promise.all([
    getItemDetail(spaceId, id),
    listAreas(spaceId),
    listAllCategories(spaceId),
    listTemplates(spaceId),
    listUsedTags(spaceId),
  ]);
  if (!detail) notFound();

  return (
    <main className="px-4 py-8 sm:px-6">
      <div className="mx-auto mb-9 w-full max-w-2xl">
        <PageHeading title="编辑藏品" backHref={`/items/${id}`} />
      </div>
      <ItemForm
        action={saveItemAction}
        initial={initialFromDetail(detail)}
        areas={areas}
        categories={categories}
        templates={templates}
        usedTags={tags.map((tag) => tag.name)}
        cancelHref={`/items/${id}`}
        sharedEditionCount={detail.editionUseCount}
      />
    </main>
  );
}
