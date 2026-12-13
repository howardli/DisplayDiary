import type { CSSProperties } from "react";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { PEEK_CLASS, fitContainClass, peekSizes } from "@/lib/images/layout";
import type { ItemCard } from "@/lib/items/types";
import { CoverImage } from "@/components/shared/cover-image";
import { SharedMark } from "@/components/shared/shared-mark";

/** 盒子格子右下角的统计文案：有子盒时标出子盒数，不含子盒时只写件数或“还是空的”。 */
function countLabel(count: number, childCount = 0): string {
  if (childCount > 0) {
    return count === 0 ? `${childCount} 个子盒` : `${childCount} 盒 · ${count} 件`;
  }
  return count === 0 ? "还是空的" : `${count} 件`;
}

/** 一格盒子的样子：名字、汇总件数、可选的子盒数，和露出来的那几件封面。 */
export interface BoxTileData {
  name: string;
  count: number;
  childCount?: number;
  // 排在最前面的几件，从盒子里露出封面（直接藏品不够时从子盒子顺次补足）
  preview: ItemCard[];
}

/** 首页或父盒里的一个盒子：格子上要的那几样，加上编号、父盒与直接藏品/子盒数。 */
export interface HomeBox extends BoxTileData {
  id: string;
  parentId: string | null;
  directCount: number;
  childCount: number;
}

/**
 * 一格盒子：排在最前面的几件从盒子里露出封面，盒子的正面写着名字和件数（有子盒时连子盒数一起写）。
 * 整格是一个链接，点开是这个盒子的页面。首页和父盒里的子盒子共用。
 */
export function BoxTile({ data, href }: { data: BoxTileData; href: string }) {
  const { name, count, childCount = 0, preview } = data;
  const label = countLabel(count, childCount);
  return (
    <Link
      href={href}
      aria-label={`${name}，${label}`}
      className="group flex h-full flex-col rounded-3xl bg-foreground/[0.045] p-3 pt-4 outline-none transition-[transform,box-shadow,background-color] duration-300 ease-out hover:-translate-y-0.5 hover:bg-foreground/[0.07] hover:shadow-lg hover:shadow-black/15 focus-visible:ring-3 focus-visible:ring-ring/50 sm:p-4 sm:pt-5"
    >
      {/* 立在盒子里的那几件。下面一小截挡在盒子正面后面，所以像是在里面 */}
      <div className={cn(PEEK_CLASS, "flex shrink-0 items-center justify-center gap-1 px-1")}>
        {preview.length === 0 ? (
          <span
            aria-hidden="true"
            className="h-full w-full rounded-xl border border-dashed border-border/80"
          />
        ) : (
          preview.map((item, index) => (
            // 手机上一格放不下三张，只露前两件
            <PeekingCover key={item.id} item={item} className={index === 2 ? "hidden sm:block" : undefined} />
          ))
        )}
      </div>

      {/* 盒子的正面。盖住封面的下沿，所以压在上一层的上面 */}
      <div className="relative z-10 mt-auto -mt-3 flex items-baseline justify-between gap-2 rounded-2xl bg-card p-3 shadow-sm ring-1 ring-border/70 sm:-mt-4 sm:p-4">
        <span className="min-w-0 truncate font-serif text-base leading-tight font-medium tracking-wide sm:text-lg">
          {name}
        </span>
        <span className="shrink-0 text-[13px] leading-tight text-muted-foreground tabular-nums">
          {label}
        </span>
      </div>
    </Link>
  );
}

/**
 * 从盒子里露出上半截的一件：封面按自己的形状居中显示、完整不裁切。
 * 高度是这一排的 --peek，宽度按它和自己的形状算；一排放不下时整排一起变窄，图在各自的格子里跟着缩小。
 */
function PeekingCover({ item, className }: { item: ItemCard; className?: string }) {
  // 已经不在手里的和列表里的卡片一样变灰
  const lost = item.lostAt !== null;
  return (
    <span
      style={{ width: `calc(var(--peek) * ${item.slot})` } as CSSProperties}
      className={cn(
        "relative flex h-full min-w-0 shrink items-center justify-center overflow-hidden rounded-md",
        className,
      )}
    >
      {/* 正分享着的：左上角一个记号，和列表里的卡片一样（见 collection/item-card.tsx） */}
      {item.shared && (
        <SharedMark
          compact
          className="absolute top-1 left-1 z-10 size-5 justify-center rounded-full bg-background/85 text-muted-foreground backdrop-blur-md"
        />
      )}
      {item.cover ? (
        <CoverImage
          image={item.cover}
          fit="responsive"
          sizes={peekSizes(item.slot)}
          className={cn(
            fitContainClass(item.cover, item.slot),
            "rounded-md shadow-sm",
            lost && "opacity-55 grayscale",
          )}
        />
      ) : (
        // 没有封面的：一张素面的卡立在里面，正中是首字。盒子本身就是深浅相近的底色，所以给它描一圈边
        <span
          className={cn(
            "flex size-full items-center justify-center rounded-md bg-card font-serif text-xl text-muted-foreground/60 ring-1 ring-border/70 select-none",
            lost && "opacity-40",
          )}
        >
          {item.title.trim().charAt(0) || "？"}
        </span>
      )}
    </span>
  );
}

/** 首页最后的那一格：新建一个盒子。 */
export function NewBoxTile({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-34 w-full flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-border text-sm text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.03] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-43"
    >
      <PlusIcon className="size-5" />
      新建盒子
    </button>
  );
}
