import type { CSSProperties, ReactNode } from "react";
import { cn } from "cn";
import { ROW_CLASS, SHELF_ROW_CLASS, type RowPlan } from "@/lib/images/layout";

/**
 * 卡片的两种排法，只管排，不管里面放什么。
 * 陈列架、搜索结果（collection/flat-list.tsx）和各个盒子（boxes/box-content.tsx）都用它们，列表加载时的占位
 * （page-bits.tsx 的 ListSkeleton）也是，所以所有地方看起来是一致的。
 *
 * 两种都是一行行一样大的栏位，图片在栏位里按比例尽量填满。
 * 栏位的形状按这一行的卡片来定（见 layout.ts 的 planRow），每张卡片拿着同一个形状各画各的栏位。
 * 高度按这一行的宽度现算（见 globals.css 的 .cover-row）：东西少的盒子把这一行撑大，东西多时退回最小高度。
 */

interface RowProps {
  // 这一行卡片的栏位：形状、张数
  plan: RowPlan;
  children: ReactNode;
}

/** 一行卡片的外框：一层容器，量得出这一行有多宽；里面是排卡片的那个元素。 */
function CoverRow({ plan, className, children }: RowProps & { className?: string }) {
  return (
    <div className="@container">
      <ul
        className={cn("cover-row flex flex-wrap", className)}
        // --ratio 是这一行栏位的形状：换行时按它算这一行放得下几栏（见 globals.css 的 .cover-row）
        style={
          { "--n": plan.n, "--units": plan.units, "--ratio": plan.ratio } as CSSProperties
        }
      >
        {children}
      </ul>
    </div>
  );
}

/** 网格：栏位排在整齐的一行行里，每张浮在一块很淡的底色上。每个子元素是一张卡片的外壳（li）。 */
export function TileGrid({ plan, children }: RowProps) {
  return (
    <CoverRow plan={plan} className={cn(ROW_CLASS, "gap-x-(--gap) gap-y-7")}>
      {children}
    </CoverRow>
  );
}

/**
 * 陈列架：卡片按行排开，每张下面一条搁板，带一点透视。
 * 卡片自己带一段和栏位同宽的搁板，相邻的卡片接起来就是一条。
 * 卡片外面（li 上）左右各留 8 像素，所以这一行的留白比网格多。
 * 栏位只有封面那么高（见 collection/item-card.tsx），各张卡片贴着这一行的底边对齐，同一行的搁板才在同一条线上；
 * 这一行就只有最高的那张封面那么高，行和行之间隔得一样远。
 */
export function ShelfGrid({ plan, children }: RowProps) {
  return (
    // 背景当成一面墙（globals.css 的 .shelf-wall），搁板立在前面
    <div className="shelf-wall perspective-[3200px] rounded-3xl px-3 pt-10 pb-6">
      <div className="transform-3d rotate-x-4 origin-top">
        <CoverRow plan={plan} className={cn(SHELF_ROW_CLASS, "items-end gap-x-(--gap) gap-y-10")}>
          {children}
        </CoverRow>
      </div>
    </div>
  );
}
