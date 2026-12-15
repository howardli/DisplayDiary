// 详情页标题下面的一行徽标（见 item-body.tsx）：已经不在手里的、所在的盒、标签。
// 形态、平台这些是资料，都在紧挨着的那张表里（见 item-facts.tsx），这里不再重复一遍。
// 主人看到的盒和标签是链接：点开那个盒子，去看打着同一个标签的藏品。拿着分享链接来的人只看得到字（viewer="guest"）。
// 只能在服务器端渲染，不改东西。
import Link from "next/link";
import { TagIcon } from "lucide-react";
import { cn } from "cn";
import { boxHref } from "@/lib/areas/links";
import { BOX_PATH_SEP } from "@/lib/areas/tree";
import { Badge } from "@/components/ui/badge";
import { buildUrl } from "@/lib/core/url";
import type { ItemDetail } from "@/lib/items/types";
import type { Viewer } from "./presentation";

// 徽标平时只有 24 点高；触屏上高一点，点得中
const badgeTouch = "pointer-coarse:min-h-8";

/** 所在的盒：多层嵌套时写完整路径，比如“游戏 / Switch”。 */
function boxName(area: NonNullable<ItemDetail["area"]>, path: ItemDetail["areaPath"]): string {
  return path.length > 0 ? path.map((entry) => entry.name).join(BOX_PATH_SEP) : area.name;
}

/** 标题下面排成一行的那几个徽标。一样都没有时（没装盒、没有标签、还在手里）整行不画，不留出一段空白。 */
export function ItemBadges({
  detail,
  viewer = "owner",
}: {
  detail: ItemDetail;
  viewer?: Viewer;
}) {
  // 拿着分享链接来的人进不了站内的页面：盒和标签只显示字
  const guest = viewer === "guest";
  const lost = detail.item.lostAt;
  const area = detail.area;

  if (!lost && !area && detail.tags.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {/* 已经不在手里的，标题下面第一眼就是它 */}
      {lost && <Badge className={cn("bg-foreground text-background", badgeTouch)}>已失去 {lost}</Badge>}
      {/* 放进了盒子的话，主人点一下打开那个盒子 */}
      {area && (
        <Badge asChild={!guest} variant="secondary" className={badgeTouch}>
          {guest ? (
            boxName(area, detail.areaPath)
          ) : (
            <Link href={boxHref(area.id)}>{boxName(area, detail.areaPath)}</Link>
          )}
        </Badge>
      )}
      {/* 主人点一下标签，到首页看打着同一个标签的藏品 */}
      {detail.tags.map((tag) => (
        <Badge key={tag.id} asChild={!guest} variant="secondary" className={badgeTouch}>
          {guest ? (
            <>
              <TagIcon />
              {tag.name}
            </>
          ) : (
            <Link href={buildUrl("/", { tag: tag.name })}>
              <TagIcon />
              {tag.name}
            </Link>
          )}
        </Badge>
      ))}
    </div>
  );
}
