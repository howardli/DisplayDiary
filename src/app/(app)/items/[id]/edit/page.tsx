import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { saveItemAction } from "@/app/items/actions";
import { ItemForm } from "@/components/item-form/item-form";
import { FormSkeleton, PageHeading } from "@/components/page-bits";
import { requireSession } from "@/lib/auth";
import { listAreas } from "@/lib/areas/queries";
import { initialFromDetail } from "@/lib/items/form-initial";
import { getItemDetail } from "@/lib/items/queries";
import { getDefaultSpaceId } from "@/lib/spaces";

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
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();
  const { id } = await params;
  const [detail, areas] = await Promise.all([
    getItemDetail(await getDefaultSpaceId(), id),
    listAreas(await getDefaultSpaceId()),
  ]);
  if (!detail) notFound();

  return (
    <main className="px-4 py-8 sm:px-6">
      <div className="mx-auto mb-9 w-full max-w-3xl">
        <PageHeading title="编辑藏品" backHref={`/items/${id}`} />
      </div>
      <ItemForm
        action={saveItemAction}
        initial={initialFromDetail(detail)}
        areas={areas}
        cancelHref={`/items/${id}`}
        sharedEditionCount={detail.editionUseCount}
      />
    </main>
  );
}
