import { Suspense } from "react";
import type { Metadata } from "next";
import { after, connection } from "next/server";
import { saveItemAction } from "@/app/items/actions";
import { ItemForm } from "@/components/item-form/item-form";
import { initialForNew } from "@/components/item-form/form-state";
import { FormSkeleton, PageHeading } from "@/components/page-bits";
import { requireSession } from "@/lib/auth";
import { listAreas } from "@/lib/areas/queries";
import { getCategory } from "@/lib/categories/registry";
import type { SearchParams } from "@/lib/items/filters";
import { deleteOrphanMedia } from "@/lib/media/queries";
import { getDefaultSpaceId } from "@/lib/spaces";

export const metadata: Metadata = {
  title: "录入藏品",
};

export default function NewItemPage({ searchParams }: PageProps<"/items/new">) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <NewItemContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewItemContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();
  const params = await searchParams;
  // 网址上带了类别就直接选好，比如从别的页面点“再录一个游戏”过来
  const requested = params.category;
  const category =
    getCategory(typeof requested === "string" ? requested : undefined)?.id ?? "game";

  // 顺手清理上传了却没有保存的图片。等页面发出去之后再做，不拖慢打开的速度。
  after(() => deleteOrphanMedia());

  const areas = await listAreas(await getDefaultSpaceId());

  return (
    <main className="px-4 py-8 sm:px-6">
      <div className="mx-auto mb-9 w-full max-w-3xl">
        <PageHeading title="录入藏品" backHref="/" />
      </div>
      <ItemForm
        action={saveItemAction}
        initial={initialForNew(category)}
        areas={areas}
        cancelHref="/"
      />
    </main>
  );
}
