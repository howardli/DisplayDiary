import type { ReactNode } from "react";
import { PageHeading } from "@/components/shared/page-bits";
import { Skeleton } from "@/components/ui/skeleton";
import type { ItemDetail } from "@/lib/items/types";
import { isFreeCategory } from "@/lib/categories/model";
import type { TemplateInfo } from "@/lib/templates/model";
import { workNames } from "@/lib/works/names";
import { ItemBadges } from "./item-badges";
import { ItemFacts } from "./item-facts";
import { PhotoGallery } from "./photo-gallery";
import { galleryImages, itemPresentation, type Viewer } from "./presentation";

// 图片占左边的一半，文字占右边；外框真正的页面和加载时的占位都用它，免得内容到了版式跳一下
const detailShellClass =
  "mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:gap-10 sm:px-6 sm:py-8 lg:flex-row lg:gap-14 lg:px-8";

interface ItemBodyProps {
  detail: ItemDetail;
  // 这个空间能用的模板。藏品所在类别用的那一个、字段的标签都要从里面认
  templates: TemplateInfo[];
  // 谁在看。拿着分享链接来的人只看得到字：没有按钮，盒、标签、关联的作品都不带链接
  viewer?: Viewer;
  // 分享链接里的令牌。公开页上要带，图片才取得到（见 src/lib/images/url.ts 的 mediaUrl）
  share?: string;
  // 标题左边“返回”去哪儿。不给就没有返回
  backHref?: string;
  // 标题右边的按钮，比如编辑、分享、删除
  actions?: ReactNode;
  // 紧跟在标题下面的东西，比如保存后的提示、并过去的提示
  notice?: ReactNode;
}

/**
 * 一件藏品的内容：图片占左边一半，右边是标题、徽标和资料。
 * 自己的详情页（src/app/(app)/items/[id]/page.tsx）和分享出去的公开页（src/app/s/[token]/page.tsx）都是它，
 * 所以两边看到的是一样的。
 */
export function ItemBody({
  detail,
  templates,
  viewer = "owner",
  share,
  backHref,
  actions,
  notice,
}: ItemBodyProps) {
  const { item, work } = detail;
  const { template, slot, format } = itemPresentation(detail, templates);

  return (
    <main className={detailShellClass}>
      {/* 图片占左边的一半，画框在这一栏里居中。外面这一层是容器：手机上画框按它的宽度来定多大 */}
      <div className="@container flex min-w-0 flex-col lg:w-1/2">
        <PhotoGallery photos={galleryImages(detail)} title={item.title} slot={slot} share={share} />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-5 sm:gap-7">
        {/* 类别像一张小标签，放在标题上面。自由添加的没有类别，就不放 */}
        <PageHeading
          size="large"
          title={item.title}
          backHref={backHref}
          kicker={detail.category && !isFreeCategory(detail.category) ? detail.category.name : undefined}
          // 标题是外文原名时，靠中文名和别名认
          subtitle={work ? workNames(work).join(" / ") || undefined : undefined}
        >
          {actions}
        </PageHeading>

        {notice}

        <ItemBadges detail={detail} template={template} format={format} viewer={viewer} />

        <ItemFacts detail={detail} template={template} viewer={viewer} />
      </div>
    </main>
  );
}

/** 内容还在读取时的占位，和真的页面是同一个外框。 */
export function ItemBodySkeleton() {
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
