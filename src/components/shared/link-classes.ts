// 像一句话里带着的链接那样的按钮：表单里的小入口（“换成别的版本”“贴链接收录”）、详情页上的“编辑”都用这两种。
// 一样的东西只写一遍，要改（比如金线的深浅）只改这里。外面用 cn 再添各自的（ml-1、text-xs 这些）。

/** 主要的入口：字下面一道金线，指上去整句变成金色。 */
export const goldLinkClass =
  "rounded text-foreground underline decoration-gold/60 underline-offset-4 outline-none hover:text-gold focus-visible:ring-3 focus-visible:ring-ring/50";

/** 次要的入口：淡色的字下面一道细线，指上去变深。 */
export const mutedLinkClass =
  "rounded text-muted-foreground underline decoration-border underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";
