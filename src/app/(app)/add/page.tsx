import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { AddHub } from "@/components/add-hub";
import { SavedNotice } from "@/components/saved-notice";
import { FormSkeleton, PageHeading } from "@/components/page-bits";
import { parsePhotoIds } from "@/lib/add/flow";
import { requireSession } from "@/lib/auth";
import type { SearchParams } from "@/lib/items/filters";
import { findPendingUploads } from "@/lib/media/queries";
import { getDefaultSpaceId } from "@/lib/spaces";

export const metadata: Metadata = {
  title: "添加藏品",
};

// 添加藏品的起点：搜一个现成的，扫码，拍照，或者从空表单开始。
export default function AddPage({ searchParams }: PageProps<"/add">) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <AddContent searchParams={searchParams} />
    </Suspense>
  );
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function AddContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();
  const params = await searchParams;
  const spaceId = await getDefaultSpaceId();

  // 从表单过来时带着的：已经拍好的照片、输了一半的名字
  const photoIds = await findPendingUploads(spaceId, parsePhotoIds(params.photos));
  const query = first(params.q);
  const savedId = first(params.saved);
  const savedTitle = first(params.savedTitle);

  return (
    <main className="px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-9">
        <PageHeading title="添加藏品" backHref="/" />
        <AddHub initialQuery={typeof query === "string" ? query.slice(0, 300) : ""} photoIds={photoIds} />
      </div>
      {typeof savedId === "string" && typeof savedTitle === "string" && (
        <SavedNotice itemId={savedId} title={savedTitle.slice(0, 300)} />
      )}
    </main>
  );
}
