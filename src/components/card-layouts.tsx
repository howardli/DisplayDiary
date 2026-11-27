import type { ReactNode } from "react";

/**
 * 卡片的两种排法，只管排，不管里面放什么。
 * 首页、搜索结果和各个展示区都用它们，所以所有地方看起来是一致的。
 */

/** 网格：等大的卡片排成整齐的格子。每个子元素是一个卡片的外壳（li）。 */
export function TileGrid({ children }: { children: ReactNode }) {
  return (
    <ul className="grid grid-cols-3 gap-x-3 gap-y-7 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
      {children}
    </ul>
  );
}

/**
 * 陈列架：卡片按行排开，每一行下面一条搁板，带一点透视。
 * 卡片自己带一段和格子同宽的搁板，相邻的卡片接起来就是一条。
 */
export function ShelfGrid({ children }: { children: ReactNode }) {
  return (
    // 背景当成一面墙，上面的光亮一些，搁板立在前面
    <div className="perspective-[3200px] rounded-3xl bg-gradient-to-b from-foreground/[0.05] via-foreground/[0.02] to-transparent px-3 pt-10 pb-6">
      <div className="transform-3d rotate-x-4 origin-top">
        <ul className="grid grid-cols-3 gap-y-10 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {children}
        </ul>
      </div>
    </div>
  );
}
