import type { CSSProperties } from "react";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { PEEK_CLASS, imageAspect, peekSizes } from "@/lib/images/layout";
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
      // 盒子里面比外面亮一点，像开口朝上的盒子；指上去整格托起来，按下去落回去
      className="group flex h-full flex-col rounded-3xl bg-foreground/[0.045] p-3 pt-4 ring-1 ring-foreground/[0.05] inset-shadow-[0_1px_0_var(--rim)] outline-none transition-[transform,box-shadow,background-color,ring-color] duration-300 ease-out hover:-translate-y-1 hover:bg-foreground/[0.06] hover:shadow-lift hover:ring-gold/25 active:translate-y-0 focus-visible:ring-3 focus-visible:ring-ring/50 sm:p-4 sm:pt-5"
    >
      {/* 立在盒子里的那几件：都站在盒底上，下面一小截挡在盒子正面后面，所以像是在里面 */}
      <div className={cn(PEEK_CLASS, "flex shrink-0 items-end justify-center gap-1 px-1")}>
        {preview.length === 0 ? (
          <span
            aria-hidden="true"
            className="h-full w-full rounded-xl border border-dashed border-border/80"
          />
        ) : (
          preview.map((item, index) => (
            // 手机上一格放不下三张，只露前两件；电脑上仍用 flex 保持封面贴底对齐
            <PeekingCover key={item.id} item={item} className={index === 2 ? "hidden sm:flex" : undefined} />
          ))
        )}
      </div>

      {/* 盒子的正面。盖住封面的下沿，所以压在上一层的上面 */}
      <div className="relative z-10 mt-auto -mt-3 flex items-baseline justify-between gap-2 rounded-2xl bg-card p-3 shadow-[0_2px_6px_-2px_rgb(0_0_0/0.35)] ring-1 ring-border/70 inset-shadow-[0_1px_0_var(--rim)] transition-shadow duration-300 group-hover:shadow-pop sm:-mt-4 sm:p-4">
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
 * 从盒子里露出上半截的一件：封面按自己的形状完整显示、不裁切，站在盒底上。
 * 高度是这一排的 --peek，宽度按它和自己的形状算；一排放不下时整排一起变窄，图在各自的格子里跟着缩小。
 * 指到盒子上时里面的东西往上冒一点。
 */
function PeekingCover({ item, className }: { item: ItemCard; className?: string }) {
  // 已经不在手里的和列表里的卡片一样变灰
  const lost = item.lostAt !== null;
  return (
    <span
      style={{ width: `calc(var(--peek) * ${item.slot})` } as CSSProperties}
      className={cn(
        // 不裁切：封面的细线和影子要落到外面（盒底上）
        "relative flex h-full min-w-0 shrink items-end justify-center transition-transform duration-500 ease-out group-hover:-translate-y-1",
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
        // 这一层正好是封面显示出来的大小：宽取格子的宽和“这一排的高 × 封面自己的形状”里面小的那个，高按形状算。
        // 和列表里的卡片一个办法（见 collection/item-card.tsx）：细线和影子贴着封面，和格子差不多形状的封面外面不再多出一圈
        <span
          className="block shrink-0"
          style={{
            width: `min(100%, calc(var(--peek) * ${imageAspect(item.cover, item.slot)}))`,
            aspectRatio: String(imageAspect(item.cover, item.slot)),
          }}
        >
          <CoverImage
            image={item.cover}
            fit="responsive"
            sizes={peekSizes(item.slot)}
            className={cn(
              "h-full w-full object-contain object-center",
              // 影子落在盒底上，一圈细线让深色的封面也分得清
              "rounded-md ring-1 ring-black/[0.06] shadow-[0_6px_12px_-4px_rgb(0_0_0/0.55)] dark:ring-white/[0.08]",
              lost && "opacity-55 grayscale",
            )}
          />
        </span>
      ) : (
        // 没有封面的：一张素面的卡立在里面，正中是首字。盒子本身就是深浅相近的底色，所以给它描一圈边
        <span
          className={cn(
            "flex size-full items-center justify-center rounded-md bg-card font-serif text-xl text-muted-foreground/60 ring-1 ring-border/70 inset-shadow-[0_1px_0_var(--rim)] select-none",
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
    // 指上去细线变成金色，里面那个加号也跟着亮：这一格是留给下一个盒子的
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-34 w-full flex-1 flex-col items-center justify-center gap-2.5 rounded-3xl border border-dashed border-border text-sm text-muted-foreground outline-none transition-[border-color,background-color,color] hover:border-gold/50 hover:bg-gold/[0.04] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.99] sm:min-h-43"
    >
      <span className="grid size-9 place-items-center rounded-full bg-foreground/[0.06] text-foreground transition-colors group-hover:bg-gold/15 group-hover:text-gold">
        <PlusIcon className="size-4.5" />
      </span>
      新建盒子
    </button>
  );
}
