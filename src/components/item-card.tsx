import { ImageIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { mediaUrl } from "@/lib/media/url";
import type { ItemCard as ItemCardData } from "@/lib/items/types";

// 没有图片时显示的占位块
function Placeholder({ title }: { title: string }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-muted/40 ring-1 ring-dashed ring-foreground/15">
      <span className="text-3xl font-semibold text-muted-foreground/50 select-none">
        {title.trim().charAt(0) || "？"}
      </span>
    </div>
  );
}

interface ItemCardProps {
  item: ItemCardData;
  // tile 是网格里的卡片，带底色和边框。
  // shelf 是陈列架里的卡片，没有外框，底下带一条搁板，像直接立在架子上。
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
          "relative aspect-[3/4] w-full rounded-lg",
          variant === "tile" &&
            "overflow-hidden bg-card ring-1 ring-foreground/10 transition-shadow group-hover:shadow-lg group-hover:ring-foreground/20",
          variant === "shelf" && "transition-opacity group-hover:opacity-90",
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
            className={cn(
              "absolute inset-0 size-full object-contain object-bottom",
              variant === "tile" && "p-2",
            )}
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

      {/* 搁板的正面。它紧贴图片的底边，并且向左右伸到格子的边缘，相邻的格子接起来就是一条。 */}
      {variant === "shelf" && (
        <span
          aria-hidden="true"
          className="relative z-10 -mx-2 -mt-1 block h-2.5 rounded-[2px] bg-gradient-to-b from-[#b48a5c] via-[#7f5c3a] to-[#563c25] shadow-[0_10px_16px_rgba(0,0,0,0.45)]"
        />
      )}

      <div className={cn("truncate text-sm font-medium", variant === "shelf" ? "mt-2.5" : "mt-2 group-hover:underline group-hover:underline-offset-2")}>
        {item.title}
      </div>
      <div className="h-4 truncate text-xs text-muted-foreground">{item.subtitle}</div>
    </Link>
  );
}

/** 还没有藏品时显示的内容。 */
export function EmptyCollection({
  filtered,
  createHref,
}: {
  filtered: boolean;
  createHref: string;
}) {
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
