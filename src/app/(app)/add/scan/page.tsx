import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { parsePhotoIds } from "@/lib/add/flow";
import { requireEntryBox } from "@/lib/areas/queries";
import { requireSession } from "@/lib/auth";
import type { SearchParams } from "@/lib/items/filters";
import { findPendingUploads } from "@/lib/media/queries";
import { getDefaultSpaceId } from "@/lib/spaces";
import { BarcodeScanner } from "@/components/scan/barcode-scanner";
import { SavedNotice } from "@/components/saved-notice";

export const metadata: Metadata = {
  title: "扫码",
};

export default function ScanPage({ searchParams }: PageProps<"/add/scan">) {
  return (
    <Suspense fallback={null}>
      <ScanContent searchParams={searchParams} />
    </Suspense>
  );
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** 在盒子里扫码：开着摄像头认条形码。认出来了带着它去表单，那边再去找对应的东西。 */
async function ScanContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // 先声明等真正的请求进来再往下走：预渲染阶段不读登录状态，也不查数据库。
  await connection();
  await requireSession();
  const params = await searchParams;
  const spaceId = await getDefaultSpaceId();

  // 和添加页一样，网址上带着是哪个盒子
  const box = await requireEntryBox(spaceId, params.box);
  if (!box) redirect("/");

  // 从表单过来时已经拍好的照片
  const photoIds = await findPendingUploads(spaceId, parsePhotoIds(params.photos));
  const savedId = first(params.saved);
  const savedTitle = first(params.savedTitle);

  return (
    <>
      <BarcodeScanner box={{ id: box.id, name: box.name }} photoIds={photoIds} />
      {typeof savedId === "string" && typeof savedTitle === "string" && (
        <SavedNotice itemId={savedId} title={savedTitle.slice(0, 300)} />
      )}
    </>
  );
}
