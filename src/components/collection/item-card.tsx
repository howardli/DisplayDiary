import type { CSSProperties } from "react";
import { ImageIcon, SearchXIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import { cardSizes, imageAspect, type RowPlan } from "@/lib/images/layout";
import { cardCaption } from "@/lib/items/card-view";
import type { ItemCard as ItemCardData } from "@/lib/items/types";
import { Button } from "@/components/ui/button";
import { CoverImage } from "@/components/shared/cover-image";
import { EmptyState } from "@/components/shared/empty-state";
import { SharedMark } from "@/components/shared/shared-mark";

// 压在图片上的小标签：已失去、已分享和照片张数。淡淡的底色加虚化，压在图片上也看得清；一圈细线，浅色封面上也分得清。
const tagClass =
  "rounded-full bg-background/75 px-2 py-0.5 text-[11px] leading-4 text-muted-foreground ring-1 ring-foreground/[0.06] backdrop-blur-md";

// 标题下面信息行里的小标签：平台、媒体格式、装帧这些版本上的字段。和后面的文字排在同一行，不折行，整行卡片才能对齐。
const pillClass =
  "max-w-full truncate rounded-full bg-foreground/[0.06] px-1.5 py-0.5 text-[11px] leading-4 text-muted-foreground";

/** 这张卡片在标题下面有没有可显示的次要信息（角标、中文名/别名、署名、副标题）。列表用它决定要不要统一留出第二行。 */
export function hasCardMeta(item: ItemCardData): boolean {
  return item.badges.length > 0 || cardCaption(item).text !== "";
}

// 栏位：宽度按这一行栏位的形状（--slot），一行里的栏位都一样宽。高度按排法各定（见 CoverSlot）：
// 网格里是这一行的高度（--h），一行里的栏位都一样大，封面在栏位里上下居中；
// 陈列架上栏位只有封面那么高，封面站在搁板上
const slotClass = "relative flex w-[calc(var(--h)*var(--slot))] justify-center";

/**
 * 栏位里封面显示出来的宽：栏位的宽减去两边的留白，和“栏位里能用的高 × 封面的形状”里面小的那个；高再按形状算。
 * 能用的高，网格里是栏位的高减去上下两圈留白；陈列架上封面站在搁板上，只减上沿那一圈。
 * 封面原来多小都不管：照这样放大到贴满一边，来源上只有两三百像素的封面也撑满栏位。
 * --h、--slot、--pad 来自栏位，--a 是封面自己的形状（见 ItemCard）。
 * 包着封面的那一层（下面 ItemCard 里的 span）就用这两个数：它正好是封面显示出来的大小，圆角、细线和影子画在它上面，
 * 横图、方图、竖图、和栏位差不多形状的图都贴着自己的轮廓，不会在一圈留白外面再画一道框。
 */
const coverWidth = (shelf: boolean) =>
  `min(calc(var(--h) * var(--slot) - 2 * var(--pad)), calc((var(--h) - ${
    shelf ? "" : "2 * "
  }var(--pad)) * var(--a)))`;

// 没有封面时显示的：一块素面的卡，细线围一圈，正中是首字、首字下面一小段金线，像一张藏书票。
function Placeholder({
  title,
  dim = false,
  variant,
}: {
  title: string;
  dim?: boolean;
  variant: "tile" | "shelf";
}) {
  return (
    <div
      className={cn(
        "absolute flex items-center justify-center rounded-xl bg-foreground/[0.03] ring-1 ring-border/80",
        // 网格里离栏位的四边一样远。陈列架上这块卡就是封面的形状（--a 就是栏位的形状），下沿站在搁板上
        variant === "tile" ? "inset-2 sm:inset-3" : "inset-x-(--pad) top-(--pad) bottom-0",
      )}
    >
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
  // tile 是网格里的卡片，栏位浮在一层很淡的底色上，封面在栏位里居中。
  // shelf 是陈列架里的卡片，没有底色，封面站在下面那条搁板上，像直接立在架子上。
  variant?: "tile" | "shelf";
  // 整理的时候用：整张卡片要当拖着排顺序的把手，下面还有一行“移到…”，太窄的卡片按不住，卡片要保证一个最小的宽度。
  // 栏位还是那么大，多出来的宽度留给标题和下面那一行
  arranged?: boolean;
  // 这一组卡片里有没有任何一张带次要信息（角标、中文名/别名、署名、副标题）。
  // 有的话每张卡片都留出同一高度的一行，有和没有的混排在一起也完全对齐；一整组都是纯自由添加、谁也没有时才省掉这一行
  showMeta?: boolean;
}

/**
 * 栏位里的东西：封面（没有封面时是那块占位的卡）、压在封面上的两块记号，陈列架上还有紧挨在下面的搁板。
 * 网格里封面在栏位里居中；陈列架上封面站在搁板上，栏位也只比封面高出一圈留白：
 * 一行就只有最高的那张封面那么高，矮的封面多的那几行不空出一大截，行和行之间隔得一样远。
 * lost 是已经不在手里的：封面变灰。
 */
function CoverSlot({
  item,
  row,
  variant,
  lost,
}: {
  item: ItemCardData;
  row: RowPlan;
  variant: "tile" | "shelf";
  lost: boolean;
}) {
  const slot = row.ratio;
  // 封面自己的形状（宽 ÷ 高）。没有封面时就是栏位的形状：占位的那块卡是按栏位的形状画的
  const aspect = item.cover ? imageAspect(item.cover, slot) : slot;
  // 压在封面上的记号离栏位上沿多远：网格里贴着栏位，陈列架上贴着封面的上沿（栏位只比封面高出上面那一圈留白）
  const tagTop = variant === "tile" ? "top-2" : "top-(--pad)";

  return (
    <>
      {/* 栏位。网格里是一层很淡的底色；陈列架上什么都没有。压在封面上的小标签按它来定位 */}
      <div
        className={cn(
          slotClass,
          // 网格里的封面浮在一块底子上，四周留一圈（--pad），不顶着栏位的边。指到卡片上时整块轻轻托起来，
          // 按下去又落回原处：像伸手去拿，又放回去
          variant === "tile" &&
            "h-(--h) items-center overflow-hidden rounded-2xl bg-foreground/[0.045] ring-1 ring-foreground/[0.05] inset-shadow-[0_1px_0_var(--rim)] [--pad:10px] p-(--pad) transition-[transform,box-shadow,background-color,ring-color] duration-300 ease-out group-hover:-translate-y-1 group-hover:bg-foreground/[0.06] group-hover:shadow-lift group-hover:ring-gold/25 group-active:translate-y-0 sm:[--pad:12px]",
          // 陈列架上封面站在搁板上：贴着栏位的下沿，左右和上沿留着一样宽的一圈，栏位也就只比封面高出上沿那一圈。
          // 指到卡片上时封面离开搁板一点，像伸手去拿
          variant === "shelf" &&
            "h-[calc(var(--cover-h)+var(--pad))] [--pad:6px] px-(--pad) pt-(--pad) transition-transform duration-300 ease-out group-hover:-translate-y-1 group-active:translate-y-0 sm:[--pad:8px]",
        )}
        // --a 是封面自己的形状；--cover-w、--cover-h 是封面显示出来的宽和高（见 coverWidth）
        style={
          {
            "--a": aspect,
            "--cover-w": coverWidth(variant === "shelf"),
            "--cover-h": "calc(var(--cover-w) / var(--a))",
          } as CSSProperties
        }
      >
        {item.cover ? (
          // 这一层正好是封面显示出来的大小。不设 position：小标签按栏位定位
          <span className="block h-(--cover-h) w-(--cover-w) shrink-0">
            <CoverImage
              image={item.cover}
              fit="responsive"
              sizes={cardSizes(row, variant)}
              className={cn(
                // 整张放进去，不拉伸、不裁切。圆角、细描边与轻阴影贴在这一层上，也就是贴在图片真实的轮廓上
                "h-full w-full object-contain object-center rounded-lg ring-1 ring-black/[0.06] dark:ring-white/[0.08]",
                variant === "tile" &&
                  "shadow-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]",
                // 架子上的封面：影子落在紧挨着的搁板上
                variant === "shelf" && "shadow-[0_8px_14px_-6px_rgb(0_0_0/0.65)]",
                lost && "opacity-55 grayscale",
              )}
            />
          </span>
        ) : (
          <Placeholder title={item.title} dim={lost} variant={variant} />
        )}

        {/* 图片的左上角只留两块记号：“已失去”是整张卡片的记号，要隔着几个格子也看得见；“已分享”说明它正分享着。
            平台、装帧这些字段不放这儿，会挡住封面上的字和图，放在标题下面。
            离左右两边的距离加起来不能超过一栏：手机上一栏只有九十到一百一十点宽，年份要写得全，不能截成“已失去 2…” */}
        {(lost || item.shared) && (
          <div
            className={cn(
              "absolute left-2 flex flex-col items-start gap-1",
              tagTop,
              // 网格里右边也留一点；陈列架的栏位更窄，右边不留，放不下时伸进卡片外面的留白里
              variant === "tile" ? "max-w-[calc(100%-1rem)]" : "max-w-full",
            )}
          >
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
          <span className={cn(tagClass, "absolute right-2 inline-flex items-center gap-1", tagTop)}>
            <ImageIcon className="size-3" />
            {item.photoCount}
          </span>
        )}
      </div>

      {/* 搁板的正面。它紧贴着栏位的底边，不压住封面，封面就站在它上面。
          向左右各伸出半个间隔和卡片外面的留白：相邻的卡片隔着间隔，两块搁板正好接上，一整行是一条 */}
      {variant === "shelf" && (
        <span aria-hidden="true" className="shelf-plank -mx-[calc(var(--gap)/2+8px)] block h-2.5" />
      )}
    </>
  );
}

/**
 * 标题下面的次要信息（固定高度 h-5、不折行）：平台/介质/装帧的小标签在前，中文名、署名、副标题跟在后面（见 cardCaption）。
 * 不管这一张有没有装帧标签、有没有中文名，和同一行里的其它卡片永远在同一条水平线上。
 */
function CardMeta({ item, badges }: { item: ItemCardData; badges: string[] }) {
  const { text, wideTail } = cardCaption(item);
  return (
    <div className="mt-1 flex h-5 items-center gap-1.5 overflow-hidden">
      {badges.length > 0 && (
        <span className="flex max-w-full shrink-0 items-center gap-1 overflow-hidden">
          {badges.map((badge) => (
            <span key={badge} className={pillClass}>
              {badge}
            </span>
          ))}
        </span>
      )}
      {text && (
        <span className="min-w-0 flex-1 truncate text-xs leading-5 text-muted-foreground">
          {text}
          {wideTail && <span className="hidden sm:inline">{` · ${wideTail}`}</span>}
        </span>
      )}
    </div>
  );
}

/**
 * 网格和陈列架共用的卡片：一块固定大小的栏位，封面在里面按原比例完整显示、不裁切，
 * 让不同尺寸与长宽比的封面在同一排里看起来协调统一。网格里封面在栏位里居中，陈列架上站在搁板上。
 * 封面上不压字，下面固定为标题加一行次要信息，保证有没有标签、有没有中文名的卡片高度完全一致。
 */
export function ItemCard({
  item,
  row,
  variant = "tile",
  arranged = false,
  showMeta = true,
}: ItemCardProps) {
  const slot = row.ratio;
  // 已经不在手里的：封面变灰，左上角标出来，一眼就能和还留着的分开。网格、陈列架、搜索结果都是这张卡片
  const lost = item.lostAt !== null;

  return (
    <Link
      href={`/items/${item.id}`}
      // 正分享着的在名字里也说一声，读屏软件和找它的人才认得出“已分享”那块记号说的是哪张卡片
      aria-label={item.shared ? `${item.title}，已分享` : item.title}
      // --slot：这一行栏位的形状，栏位的宽度按它算
      style={{ "--slot": slot } as CSSProperties}
      className={cn(
        "group block min-w-0 rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        // 卡片和栏位一样宽
        "w-[calc(var(--h)*var(--slot))]",
        arranged && "min-w-36 pointer-coarse:min-w-40",
      )}
    >
      <CoverSlot item={item} row={row} variant={variant} lost={lost} />

      <div
        className={cn(
          "truncate text-sm leading-5 font-medium",
          variant === "shelf" ? "mt-3" : "mt-2.5",
          lost && "text-muted-foreground",
        )}
      >
        {item.title}
      </div>
      {/* 格子窄，标签最多两个 */}
      {showMeta && <CardMeta item={item} badges={item.badges.slice(0, 2)} />}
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
