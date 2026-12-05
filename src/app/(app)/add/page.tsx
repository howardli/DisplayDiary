import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AddHub } from "@/components/add-hub";
import { SavedNotice } from "@/components/saved-notice";
import { FormSkeleton, PageHeading } from "@/components/page-bits";
import { parsePhotoIds } from "@/lib/add/flow";
import { boxHref } from "@/lib/areas/links";
import { requireEntryBox } from "@/lib/areas/queries";
import { requireSession } from "@/lib/auth";
import type { SearchParams } from "@/lib/items/filters";
import { findPendingUploads } from "@/lib/media/queries";
import { getDefaultSpaceId } from "@/lib/spaces";

export const metadata: Metadata = {
  title: "添加藏品",
};

// 在盒子里添加藏品的起点：搜一个现成的，扫码，拍照，或者从空表单开始。新录的藏品放进这个盒子。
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

  // 录入只能在盒子里进行，网址上带着是哪个盒子。没带、或者盒子已经不在了，回首页去挑一个
  const box = await requireEntryBox(spaceId, params.box);
  if (!box) redirect("/");

  // 从表单过来时带着的：已经拍好的照片、输了一半的名字
  const photoIds = await findPendingUploads(spaceId, parsePhotoIds(params.photos));
  const query = first(params.q);
  const savedId = first(params.saved);
  const savedTitle = first(params.savedTitle);

  return (
    <main className="px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-9">
        <PageHeading title="添加藏品" backHref={boxHref(box.id)} subtitle={`录到「${box.name}」`} />
        <AddHub
          box={{ id: box.id, name: box.name }}
          initialQuery={typeof query === "string" ? query.slice(0, 300) : ""}
          photoIds={photoIds}
        />
      </div>
      {typeof savedId === "string" && typeof savedTitle === "string" && (
        <SavedNotice itemId={savedId} title={savedTitle.slice(0, 300)} />
      )}
    </main>
  );
}
