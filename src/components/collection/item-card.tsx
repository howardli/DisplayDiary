import type { CSSProperties } from "react";
import { ImageIcon, SearchXIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { cardSizes, fitContainClass, type RowPlan } from "@/lib/images/layout";
import { workNames } from "@/lib/works/names";
import type { ItemCard as ItemCardData } from "@/lib/items/types";
import { Button } from "@/components/ui/button";
import { CoverImage } from "@/components/shared/cover-image";
import { EmptyState } from "@/components/shared/empty-state";
import { SharedMark } from "@/components/shared/shared-mark";

// 压在图片上的小标签：已失去、已分享和照片张数。淡淡的底色加虚化，压在图片上也看得清；一圈细线，浅色封面上也分得清。
const tagClass =
  "rounded-full bg-background/75 px-2 py-0.5 text-[11px] leading-4 text-muted-foreground ring-1 ring-foreground/[0.06] backdrop-blur-md";

// 标题下面的小标签：平台、媒体格式、装帧这些版本上的字段。不在图片上，不用半透明和虚化，一层很淡的底色就够。
const pillClass =
  "max-w-full truncate rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] leading-4 text-muted-foreground";

// 栏位：高度和同一行里的一样（--h），宽度按这一行栏位的形状（--slot）。一行里的栏位都一样大，内部居中摆放封面
const slotClass = "relative flex h-(--h) w-[calc(var(--h)*var(--slot))] items-center justify-center";

// 没有封面时显示的：一块素面的卡，细线围一圈，正中是首字、首字下面一小段金线，像一张藏书票。
function Placeholder({ title, dim = false }: { title: string; dim?: boolean }) {
  return (
    <div className="absolute inset-2 flex items-center justify-center rounded-xl bg-foreground/[0.03] ring-1 ring-border/80 sm:inset-3">
      <span
        className={cn(
          "flex flex-col items-center gap-2 font-serif text-5xl leading-none text-muted-foreground/60 select-none",
          dim && "opacity-40",
        )}
      >
        <span>{title.trim().charAt(0) || "？"}</span>
        <span aria-hidden="true" className="h-px w-4 bg-gold/50" />
      </span>
    </div>
  );
}

interface ItemCardProps {
  item: ItemCardData;
  // 这一行卡片的栏位：形状（宽高比，宽 ÷ 高）和这一行里有几张卡片，见 layout.ts 的 planRow。
  // 栏位是固定大小的，同一行里都一样，按类别来定；图片不一定也是这个形状，在栏位里按比例缩放，贴着长边或者宽边尽量填满。
  // 张数是给 sizes 用的：卡片多时栏位比卡片少时矮（见 layout.ts 的 cardSizes），浏览器才知道该取哪一档图
  row: RowPlan;
  // tile 是网格里的卡片，栏位浮在一层很淡的底色上。
  // shelf 是陈列架里的卡片，没有底色，底下带一条搁板，像直接立在架子上。
  variant?: "tile" | "shelf";
  // 整理的时候用：整张卡片要当拖着排顺序的把手，下面还有一行“移到…”，太窄的卡片按不住，卡片要保证一个最小的宽度。
  // 栏位还是那么大，多出来的宽度留给标题和下面那一行
  arranged?: boolean;
}

/**
 * 网格和陈列架共用的卡片：一块固定大小的栏位，图片在里面按原比例完整居中显示、不裁切，
 * 让不同尺寸与长宽比的封面在同一排里看起来协调统一。封面上不压字，下面依次是标题、别名、平台或装帧的小标签、一行说明。
 */
export function ItemCard({
  item,
  row,
  variant = "tile",
  arranged = false,
}: ItemCardProps) {
  const slot = row.ratio;
  // 格子窄，标签最多两个
  const badges = item.badges.slice(0, 2);
  // 已经不在手里的：封面变灰，左上角标出来，一眼就能和还留着的分开。网格、陈列架、搜索结果都是这张卡片
  const lost = item.lostAt !== null;

  return (
    <Link
      href={`/items/${item.id}`}
      // 正分享着的在名字里也说一声，读屏软件和找它的人才认得出“已分享”那块记号说的是哪张卡片
      aria-label={item.shared ? `${item.title}，已分享` : item.title}
      // 这一行的栏位形状：栏位的宽度按它算
      style={{ "--slot": slot } as CSSProperties}
      className={cn(
        "group block min-w-0 rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        // 卡片和栏位一样宽
        "w-[calc(var(--h)*var(--slot))]",
        arranged && "min-w-36 pointer-coarse:min-w-40",
      )}
    >
      {/* 栏位。网格里是一层很淡的底色；陈列架上什么都没有。压在封面上的小标签按它来定位 */}
      <div
        className={cn(
          slotClass,
          // 网格里的封面浮在一块底子上，四周留一圈，不顶着栏位的边。指到卡片上时整块轻轻托起来，
          // 按下去又落回原处：像伸手去拿，又放回去
          variant === "tile" &&
            "overflow-hidden rounded-2xl bg-foreground/[0.045] ring-1 ring-foreground/[0.05] inset-shadow-[0_1px_0_var(--rim)] p-2.5 transition-[transform,box-shadow,background-color,ring-color] duration-300 ease-out group-hover:-translate-y-1 group-hover:bg-foreground/[0.06] group-hover:shadow-lift group-hover:ring-gold/25 group-active:translate-y-0 sm:p-3",
          variant === "shelf" &&
            "p-1.5 transition-transform duration-300 ease-out group-hover:-translate-y-1 group-active:translate-y-0 sm:p-2",
        )}
      >
        {item.cover ? (
          <CoverImage
            image={item.cover}
            fit="responsive"
            sizes={cardSizes(row, variant)}
            className={cn(
              // 整张居中放进去：图片比栏位胖就贴着左右两边，比栏位瘦就贴着上下两边，不拉伸、不裁切。
              // 圆角、细描边与轻阴影贴在图片真实轮廓上，让横图、方图、竖图在同一排里都显得协调
              fitContainClass(item.cover, slot),
              "rounded-lg ring-1 ring-black/[0.06] dark:ring-white/[0.08]",
              variant === "tile" &&
                "shadow-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]",
              // 架子上的封面：影子落在紧挨着的搁板上
              variant === "shelf" && "shadow-[0_8px_14px_-6px_rgb(0_0_0/0.65)]",
              lost && "opacity-55 grayscale",
            )}
          />
        ) : (
          <Placeholder title={item.title} dim={lost} />
        )}

        {/* 图片的左上角只留两块记号：“已失去”是整张卡片的记号，要隔着几个格子也看得见；“已分享”说明它正分享着。
            平台、装帧这些字段不放这儿，会挡住封面上的字和图，放在标题下面。 */}
        {(lost || item.shared) && (
          <div className="absolute top-2 left-2 flex max-w-[70%] flex-col items-start gap-1">
            {item.lostAt !== null && (
              <span
                className={cn(
                  tagClass,
                  // 反色的一块，比照片张数那个标签重
                  "max-w-full truncate bg-foreground text-background backdrop-blur-none",
                )}
              >
                已失去 {item.lostAt.slice(0, 4)}
              </span>
            )}
            {item.shared && <SharedMark className={tagClass} />}
          </div>
        )}

        {item.photoCount > 1 && (
          <span className={cn(tagClass, "absolute top-2 right-2 inline-flex items-center gap-1")}>
            <ImageIcon className="size-3" />
            {item.photoCount}
          </span>
        )}
      </div>

      {/* 搁板的正面。它紧贴着栏位的底边，不压住封面；向左右伸到留白的边缘，相邻的卡片接起来就是一条。 */}
      {variant === "shelf" && (
        <span
          aria-hidden="true"
          className="shelf-plank -mx-2 block h-2.5 rounded-[2px]"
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
      {/* 中文名和别名：标题是外文原名时靠它认。有才占一行，没有的卡片不占，同一行里的高矮才整齐 */}
      {workNames(item).length > 0 && (
        <div className="truncate text-xs text-muted-foreground">{workNames(item).join(" / ")}</div>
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

/**
 * 一件都没有时显示的内容。filtered 是搜索、筛选之后没有符合条件的。
 * 这里不放“录入”：录入只能在盒子里进行，所以只带人回盒子那儿。
 */
export function EmptyCollection({ filtered }: { filtered: boolean }) {
  return (
    <EmptyState
      icon={filtered ? <SearchXIcon className="size-5" /> : undefined}
      title={filtered ? "没有符合条件的藏品" : "还没有藏品"}
      action={
        !filtered ? (
          <Button asChild variant="outline">
            <Link href="/">回盒子</Link>
          </Button>
        ) : undefined
      }
    >
      {filtered ? "换个关键词，或者放宽筛选条件试试。" : "回到盒子里，点开一个盒子就能录入。"}
    </EmptyState>
  );
}
