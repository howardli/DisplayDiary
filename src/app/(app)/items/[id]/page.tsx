import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PencilIcon } from "lucide-react";
import { DeleteItemButton } from "@/components/item-detail/delete-item-button";
import { ItemNotice } from "@/components/item-detail/item-notice";
import { MergeOffer } from "@/components/item-detail/merge-offer";
import { PageHeading } from "@/components/shared/page-bits";
import { PhotoGallery, type GalleryPhoto } from "@/components/item-detail/photo-gallery";
import { slotRatioFor } from "@/lib/images/layout";
import { boxHref } from "@/lib/areas/links";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isFreeCategory } from "@/lib/categories/model";
import type { Media } from "@/db/schema";
import { parseSaveNote, saveNoteText } from "@/lib/items/save-note";
import { workNames } from "@/lib/works/names";
import { requestSpace } from "@/lib/spaces/guard";
import { TemplateSet, templateOf } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";
import { getItemDetailWithMerge } from "@/lib/items/queries/detail";
import { FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { Format } from "@/lib/templates/definition";
import { isFormat } from "@/lib/templates/values";
import { ItemBadges } from "@/app/(app)/items/[id]/_view/item-badges";
import { ItemFacts } from "@/app/(app)/items/[id]/_view/item-facts";

export const metadata: Metadata = {
  title: "藏品详情",
};

// 图片占左边的一半，文字占右边；外框真正的页面和加载时的占位都用它，免得内容到了版式跳一下
const detailShellClass =
  "mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:gap-10 sm:px-6 sm:py-8 lg:flex-row lg:gap-14 lg:px-8";

/** 相册里的一张图：编号和它自己的像素尺寸。放大查看时取哪一档，由图片自己的记录决定。 */
function galleryPhoto({ id, width, height, originalKey, mediumKey }: Media): GalleryPhoto {
  return { id, width, height, originalIsMedium: originalKey === mediumKey };
}

export default function ItemPage({ params, searchParams }: PageProps<"/items/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <ItemContent params={params} searchParams={searchParams} />
    </Suspense>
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
  // 保存时系统替人做了什么（填的版本之前就有了，用的是它）：网址上带着，页面上说一声
  const note = parseSaveNote(query.note);
  const [detail, templates] = await Promise.all([
    getItemDetailWithMerge(spaceId, id),
    listTemplates(spaceId),
  ]);
  if (!detail) notFound();

  const { item, work, edition } = detail;
  // 挂的是自己录的东西：它可能就是已经有的哪几样，页面上一直提示，点了才并（见 merge-offer.tsx）
  const ownThing = work?.ownerSpaceId === spaceId ? { workId: work.id, title: work.title } : null;
  // 没有照片时显示的封面：版本的官方封面，版本没有再用作品的
  const fallback = detail.editionCover ?? detail.workCover;
  // 所在的类别用的模板。自由添加的没有，按 FREE_TEMPLATE 走，这样下面读字段的代码只有一套
  const template =
    templateOf(new TemplateSet(templates).forCategory(detail.category)) ?? FREE_TEMPLATE;
  // 画框的形状跟着类别用的模板走，和列表里这个类别的栏位一个形状
  const slot = slotRatioFor(template.id);
  const format: Format | null = isFormat(edition?.attributes.format)
    ? edition.attributes.format
    : null;
  // 在盒子里的藏品，返回和“所在的盒”都指向那个盒子；不在的回首页
  const box = detail.area ? boxHref(detail.area.id) : undefined;

  return (
    <main className={detailShellClass}>
      {/* 图片占左边的一半，画框在这一栏里居中。外面这一层是容器：手机上画框按它的宽度来定多大 */}
      <div className="@container flex min-w-0 flex-col lg:w-1/2">
        <PhotoGallery
          photos={detail.photos.map(galleryPhoto)}
          fallback={fallback ? galleryPhoto(fallback) : null}
          title={item.title}
          slot={slot}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-5 sm:gap-7">
        {/* 类别像一张小标签，放在标题上面。自由添加的没有类别，就不放 */}
        <PageHeading
          title={item.title}
          backHref={box ?? "/"}
          kicker={detail.category && !isFreeCategory(detail.category) ? detail.category.name : undefined}
          // 标题是外文原名时，靠中文名和别名认
          subtitle={work ? workNames(work).join(" / ") || undefined : undefined}
        >
          <Button variant="ghost" asChild>
            <Link href={`/items/${item.id}/edit`}>
              <PencilIcon />
              编辑
            </Link>
          </Button>
          <DeleteItemButton itemId={item.id} title={item.title} backHref={box} />
        </PageHeading>

        {/* 这一句留在 ItemNotice 自己的状态里：网址上的参数去掉以后页面会重新渲染，不能跟着一起没了 */}
        <ItemNotice key={item.id} text={note ? saveNoteText(note) : undefined} />

        {/* 一直挂着：并过去了那一句结果要留在它自己的状态里，刷新以后还在 */}
        <MergeOffer own={ownThing} candidates={detail.mergeCandidates} />

        <ItemBadges detail={detail} template={template} format={format} />

        <ItemFacts detail={detail} template={template} />
      </div>
    </main>
  );
}

function DetailSkeleton() {
  return (
    <main className={detailShellClass} aria-busy="true">
      {/* 按一个最常见的 3:4 画框来占位，大小和真的一样 */}
      <div className="@container flex min-w-0 flex-col lg:w-1/2">
        <Skeleton className="mx-auto aspect-[3/4] w-full max-w-[calc(62dvh*0.75)] rounded-3xl lg:aspect-auto lg:h-[min(520px,70dvh)] lg:w-[calc(min(520px,70dvh)*0.75)]" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-5 sm:gap-7">
        <Skeleton className="h-9 w-2/3 rounded-lg" />
        <Skeleton className="h-8 w-3/4 rounded-full" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </main>
  );
}
