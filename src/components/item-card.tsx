import { ImageIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { mediaUrl } from "@/lib/media/url";
import type { ItemCard as ItemCardData } from "@/lib/items/types";
import { Button } from "@/components/ui/button";

// 压在图片上的小标签：已失去和照片张数。淡淡的底色加虚化，压在图片上也看得清。
const tagClass =
  "rounded-full bg-background/75 px-2 py-0.5 text-[11px] leading-4 text-muted-foreground backdrop-blur-md";

// 标题下面的小标签：平台、媒体格式、装帧这些版本上的字段。不在图片上，不用半透明和虚化，一层很淡的底色就够。
const pillClass =
  "max-w-full truncate rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] leading-4 text-muted-foreground";

// 没有图片时显示的占位块：格子正中一个大大的首字，像书脊上的字。
function Placeholder({ title, dim = false }: { title: string; dim?: boolean }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <span
        className={cn(
          "font-serif text-5xl text-muted-foreground/40 select-none",
          dim && "opacity-40",
        )}
      >
        {title.trim().charAt(0) || "？"}
      </span>
    </div>
  );
}

interface ItemCardProps {
  item: ItemCardData;
  // tile 是网格里的卡片，带一层很淡的底色。
  // shelf 是陈列架里的卡片，没有底色，底下带一条搁板，像直接立在架子上。
  variant?: "tile" | "shelf";
}

/**
 * 网格和陈列架共用的卡片：一块等大的格子，图片完整显示、不裁切，底边对齐，
 * 像立在同一个架子上。封面上不压字，下面依次是标题、别名、平台或装帧的小标签、一行说明。
 */
export function ItemCard({ item, variant = "tile" }: ItemCardProps) {
  const thumb = mediaUrl(item.coverMediaId ?? "", "thumb");
  const medium = mediaUrl(item.coverMediaId ?? "", "medium");
  // 格子窄，标签最多两个
  const badges = item.badges.slice(0, 2);
  // 已经不在手里的：封面变灰，左上角标出来，一眼就能和还留着的分开。网格、陈列架、搜索结果都是这张卡片
  const lost = item.lostAt !== null;

  return (
    <Link
      href={`/items/${item.id}`}
      aria-label={item.title}
      className="group block min-w-0 rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <div
        className={cn(
          "relative aspect-[3/4] w-full rounded-2xl",
          // 指到卡片上时轻轻托起来一点
          variant === "tile" &&
            "overflow-hidden bg-foreground/[0.045] transition-[transform,box-shadow,background-color] duration-300 ease-out group-hover:-translate-y-0.5 group-hover:bg-foreground/[0.07] group-hover:shadow-lg group-hover:shadow-black/15",
          variant === "shelf" &&
            "transition-transform duration-300 ease-out group-hover:-translate-y-1",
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
              "absolute inset-0 size-full object-contain object-bottom transition-transform duration-500 ease-out group-hover:scale-[1.02]",
              variant === "tile" && "p-2.5",
              lost && "opacity-55 grayscale",
            )}
          />
        ) : (
          <Placeholder title={item.title} dim={lost} />
        )}

        {/* 只有“已失去”留在图片上：它是整张卡片的记号，要隔着几个格子也看得见。
            平台、装帧这些字段不放这儿，会挡住封面上的字和图，放在标题下面。 */}
        {lost && (
          <span
            className={cn(
              tagClass,
              // 反色的一块，比照片张数那个标签重
              "absolute top-2 left-2 max-w-[70%] truncate bg-foreground text-background backdrop-blur-none",
            )}
          >
            已失去{item.lostAt ? ` ${item.lostAt.slice(0, 4)}` : ""}
          </span>
        )}

        {item.photoCount > 1 && (
          <span className={cn(tagClass, "absolute top-2 right-2 inline-flex items-center gap-1")}>
            <ImageIcon className="size-3" />
            {item.photoCount}
          </span>
        )}
      </div>

      {/* 搁板的正面。它紧贴图片的底边，并且向左右伸到格子的边缘，相邻的格子接起来就是一条。 */}
      {variant === "shelf" && (
        <span
          aria-hidden="true"
          className="relative z-10 -mx-2 -mt-1 block h-2.5 rounded-[2px] bg-gradient-to-b from-[#c99c68] via-[#8b6540] to-[#583d26] shadow-[0_14px_18px_-8px_rgba(0,0,0,0.5)]"
        />
      )}

      <div
        className={cn(
          "truncate text-sm font-medium",
          variant === "shelf" ? "mt-3" : "mt-2.5",
          lost && "text-muted-foreground",
        )}
      >
        {item.title}
      </div>
      {/* 别名（中文名、简称）：标题是外文原名时靠它认。有才占一行，没有的卡片不占，同一行里的高矮才整齐 */}
      {item.aliases.length > 0 && (
        <div className="truncate text-xs text-muted-foreground">{item.aliases.join(" / ")}</div>
      )}
      {/* 平台、媒体格式、装帧：同一个作品有好几个版本时，靠它们分清是哪一个，所以紧跟着标题，
          排在说明那一行前面，和挑版本时的写法（editionSummary）一样。
          放不下时换一行，不截字；一个标签自己就比格子宽时才省略 */}
      {badges.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {badges.map((badge) => (
            <span key={badge} className={pillClass}>
              {badge}
            </span>
          ))}
        </div>
      )}
      <div
        className={cn(
          "h-4 truncate text-xs text-muted-foreground",
          // 上面是标签时隔开一点，标签自己的留白不够
          badges.length > 0 && "mt-1",
        )}
      >
        {item.subtitle}
      </div>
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
    <div className="flex flex-col items-center gap-4 rounded-3xl bg-foreground/[0.03] px-6 py-20 text-center">
      <p className="font-serif text-2xl">{filtered ? "没有符合条件的藏品" : "还没有藏品"}</p>
      <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
        {filtered ? "换个关键词，或者放宽筛选条件试试。" : "从第一件开始，把它拍下来放进来。"}
      </p>
      <Button asChild className="mt-2">
        <Link href={createHref}>
          <PlusIcon />
          录入藏品
        </Link>
      </Button>
    </div>
  );
}
