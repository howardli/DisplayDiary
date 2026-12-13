import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PencilIcon } from "lucide-react";
import { PageContent } from "@/components/shared/page-bits";
import { DeleteItemButton } from "@/components/item-detail/delete-item-button";
import { ItemBody, ItemBodySkeleton } from "@/components/item-detail/item-body";
import { ItemNotice } from "@/components/item-detail/item-notice";
import { MergeOffer } from "@/components/item-detail/merge-offer";
import { ShareItemButton } from "@/components/item-detail/share-item-button";
import { boxHref } from "@/lib/areas/links";
import { isUuid } from "@/lib/core/text";
import { Button } from "@/components/ui/button";
import { parseSaveNote, saveNoteText } from "@/lib/items/save-note";
import { getItemDetailWithMerge } from "@/lib/items/queries/detail";
import { findShareOfItem } from "@/lib/shares/queries";
import { requestSpace } from "@/lib/spaces/guard";
import { listTemplates } from "@/lib/templates/queries";

export const metadata: Metadata = {
  title: "藏品详情",
};

export default function ItemPage({ params, searchParams }: PageProps<"/items/[id]">) {
  return (
    <PageContent fallback={<ItemBodySkeleton />}>
      <ItemContent params={params} searchParams={searchParams} />
    </PageContent>
  );
}

async function ItemContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const spaceId = await requestSpace();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  // 保存时系统替人做了什么（填的版本之前就有了，用的是它）：网址上带着，页面上说一声
  const note = parseSaveNote(query.note);
  const [detail, templates, share] = await Promise.all([
    getItemDetailWithMerge(spaceId, id),
    listTemplates(spaceId),
    findShareOfItem(spaceId, id),
  ]);
  if (!detail) notFound();

  const { item, work } = detail;
  // 挂的是自己录的东西：它可能就是已经有的哪几样，页面上一直提示，点了才并（见 merge-offer.tsx）
  const ownThing = work?.ownerSpaceId === spaceId ? { workId: work.id, title: work.title } : null;
  // 在盒子里的藏品，返回和“所在的盒”都指向那个盒子；不在的回首页
  const box = detail.area ? boxHref(detail.area.id) : undefined;

  return (
    <ItemBody
      detail={detail}
      templates={templates}
      backHref={box ?? "/"}
      actions={
        <>
          {/* 编辑是这一页最主要的动作，用细线的那一种，比分享、删除显眼一点 */}
          <Button variant="outline" asChild>
            <Link href={`/items/${item.id}/edit`}>
              <PencilIcon />
              编辑
            </Link>
          </Button>
          <ShareItemButton itemId={item.id} token={share} />
          <DeleteItemButton itemId={item.id} title={item.title} backHref={box} />
        </>
      }
      notice={
        <>
          {/* 这一句留在 ItemNotice 自己的状态里：网址上的参数去掉以后页面会重新渲染，不能跟着一起没了 */}
          <ItemNotice key={item.id} text={note ? saveNoteText(note) : undefined} />
          {/* 一直挂着：并过去了那一句结果要留在它自己的状态里，刷新以后还在 */}
          <MergeOffer own={ownThing} candidates={detail.mergeCandidates} />
        </>
      }
    />
  );
}
