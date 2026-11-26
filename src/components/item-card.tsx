import Link from "next/link";
import { ImageIcon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import { mediaUrl } from "@/lib/media/url";
import type { ItemCard as ItemCardData } from "@/lib/items/types";

// 没有图片时显示的占位块
function Placeholder({ title }: { title: string }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-muted/40">
      <span className="text-3xl font-semibold text-muted-foreground/50 select-none">
        {title.trim().charAt(0) || "？"}
      </span>
    </div>
  );
}

interface ItemCardProps {
  item: ItemCardData;
  // 陈列架里的卡片不带外框，像直接立在搁板上
  variant?: "tile" | "shelf";
}

/**
 * 网格和陈列架共用的卡片：一块等大的格子，图片完整显示、不裁切，底边对齐，
 * 像立在同一个架子上。下面一行标题、一行说明。
 */
export function ItemCard({ item, variant = "tile" }: ItemCardProps) {
  const thumb = mediaUrl(item.coverMediaId ?? "", "thumb");
  const medium = mediaUrl(item.coverMediaId ?? "", "medium");
  const badges = item.badges.slice(0, 2);

  return (
    <Link
      href={`/items/${item.id}`}
      aria-label={item.title}
      className="group block min-w-0 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <div
        className={cn(
          "relative aspect-[3/4] w-full overflow-hidden rounded-lg",
          variant === "tile" && "bg-card ring-1 ring-foreground/10 transition-shadow group-hover:shadow-lg group-hover:ring-foreground/20",
          variant === "shelf" && "bg-transparent",
        )}
      >
        {item.coverMediaId ? (
          <img
            src={thumb}
            srcSet={`${thumb} 320w, ${medium} 1280w`}
            sizes="(max-width: 640px) 32vw, 220px"
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full object-contain object-bottom p-2"
          />
        ) : (
          <Placeholder title={item.title} />
        )}

        {badges.length > 0 && (
          <span className="absolute top-1.5 left-1.5 flex max-w-[70%] flex-col items-start gap-1">
            {badges.map((badge) => (
              <span
                key={badge}
                className="max-w-full truncate rounded-md bg-background/85 px-1.5 py-0.5 text-[11px] leading-4 text-foreground ring-1 ring-foreground/10 backdrop-blur"
              >
                {badge}
              </span>
            ))}
          </span>
        )}

        {item.photoCount > 1 && (
          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-md bg-background/85 px-1.5 py-0.5 text-[11px] leading-4 text-muted-foreground ring-1 ring-foreground/10 backdrop-blur">
            <ImageIcon className="size-3" />
            {item.photoCount}
          </span>
        )}
      </div>

      <div className="mt-2 truncate text-sm font-medium group-hover:underline group-hover:underline-offset-2">
        {item.title}
      </div>
      <div className="h-4 truncate text-xs text-muted-foreground">{item.subtitle}</div>
    </Link>
  );
}

/** 还没有藏品时显示的内容。 */
export function EmptyCollection({ filtered, createHref }: { filtered: boolean; createHref: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-input px-6 py-16 text-center">
      <p className="text-lg font-medium">{filtered ? "没有符合条件的藏品" : "还没有藏品"}</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        {filtered ? "换个关键词，或者放宽筛选条件试试。" : "从第一件开始，把它拍下来放进来。"}
      </p>
      <Link
        href={createHref}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/80 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <PlusIcon className="size-4" />
        录入藏品
      </Link>
    </div>
  );
}
