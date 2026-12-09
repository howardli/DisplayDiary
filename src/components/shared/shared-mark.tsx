// 卡片上的“已分享”记号：这件藏品正分享着，知道链接的人都能看（见 src/lib/shares/）。
// 列表里的卡片（collection/item-card.tsx）和首页上从盒子里露出来的封面（boxes/box-tile.tsx）都用，
// 所以放在共用的小件里。长什么样（大小、底色）由用的地方按自己那儿的写法给，这里是类名 className。
import { LinkIcon } from "lucide-react";
import { cn } from "cn";

/**
 * 只是给人看的：卡片自己的名字里已经说了“已分享”，所以对读屏软件藏起来。
 * compact 是露出来的那一小截封面上用的：只有一个图标。
 */
export function SharedMark({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cn("inline-flex items-center gap-1", className)}>
      <LinkIcon className="size-3" />
      {compact ? null : "已分享"}
    </span>
  );
}
