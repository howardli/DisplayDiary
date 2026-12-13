import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageContent } from "@/components/shared/page-bits";
import { ItemBody, ItemBodySkeleton } from "@/components/item-detail/item-body";
import { itemSummary, previewImage } from "@/components/item-detail/presentation";
import { BrandLink } from "@/components/shared/brand-link";
import { appUrl } from "@/lib/core/site";
import { SHARE_PREFIX } from "@/lib/shares/links";
import { loadSharedItem } from "@/app/s/[token]/_view/load";

/**
 * 分享出去的一件藏品（链接见 src/lib/shares/links.ts）。不用登录：拿着链接的人都能看。
 * 读的是藏品现在的样子，不是分享那时候的：主人改了资料、换了照片，刷新就是新的。
 * 每次请求现查、不缓存，主人关掉分享以后马上就打不开。
 * 和别的页面一样先送一个外壳出去，内容放在 PageContent 里现出；关掉的链接和站里别的“没找到”一样，
 * 外壳的状态码还是 200，要看的是页面里有没有这件藏品。
 */
export default function SharePage({ params }: PageProps<"/s/[token]">) {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* 没有登录后的那条导航（那在 (app) 这一组里）：来的人多半没有账号。留一个名字，点它回首页 */}
      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center px-4 sm:px-6 lg:px-8">
          <BrandLink />
        </div>
      </header>
      <div className="flex-1">
        <PageContent fallback={<ItemBodySkeleton />}>
          <SharedItem params={params} />
        </PageContent>
      </div>
    </div>
  );
}

// 读网址上的令牌要等到请求进来，所以放在 PageContent 里面
async function SharedItem({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const shared = await loadSharedItem(token);
  if (!shared) notFound();

  return (
    <ItemBody
      detail={shared.detail}
      templates={shared.templates}
      viewer="guest"
      share={token}
    />
  );
}

/**
 * 贴到聊天软件里时显示的那张预览卡片：标题、一句说明、一张图（相册的第一张）。
 * 图要写完整的地址，还要带着令牌：来取的是聊天软件的服务器，没有登录。
 * 不收录：这个页面的网址本身就是通行证，不能让搜索引擎把它记下来，也不能顺着 Referer 带给别的站。
 */
export async function generateMetadata({ params }: PageProps<"/s/[token]">): Promise<Metadata> {
  const { token } = await params;
  const shared = await loadSharedItem(token);

  const base: Metadata = {
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
  if (!shared) return { ...base, title: "链接已关闭" };

  const { detail } = shared;
  const title = detail.item.title;
  const description = itemSummary(detail);
  const image = previewImage(detail, token);
  return {
    ...base,
    title,
    description,
    openGraph: {
      title,
      description,
      // 这个页面自己的完整地址
      url: appUrl(`${SHARE_PREFIX}${token}`),
      images: image ? [{ url: appUrl(image.path), width: image.width, height: image.height, type: image.type }] : [],
    },
  };
}
