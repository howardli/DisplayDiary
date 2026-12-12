// 详情页标题下面的一行徽标（见 item-body.tsx）：已经不在手里的、形态、版本上的小标签、所在的盒、标签。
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
import { FORMAT_LABELS, type Format, type TemplateDef } from "@/lib/templates/definition";
import { badgeLabels } from "@/lib/templates/values";
import type { Viewer } from "./presentation";

// 徽标平时只有 24 点高；触屏上高一点，点得中
const badgeTouch = "pointer-coarse:min-h-8";

/** 标题下面排成一行的那几个徽标。template 是这件藏品所在类别用的模板，format 是版本的形态。 */
export function ItemBadges({
  detail,
  template,
  format,
  viewer = "owner",
}: {
  detail: ItemDetail;
  template: TemplateDef;
  format: Format | null;
  viewer?: Viewer;
}) {
  // 拿着分享链接来的人进不了站内的页面：盒和标签只显示字
  const guest = viewer === "guest";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {/* 已经不在手里的，标题下面第一眼就是它 */}
      {detail.item.lostAt && (
        <Badge className={cn("bg-foreground text-background", badgeTouch)}>
          已失去 {detail.item.lostAt}
        </Badge>
      )}
      {format && (
        <Badge
          variant={format === "digital" ? "secondary" : "outline"}
          className={badgeTouch}
        >
          {FORMAT_LABELS[format]}
        </Badge>
      )}
      {badgeLabels(template, detail.edition?.attributes).map((badge) => (
        <Badge key={badge} variant="outline" className={badgeTouch}>
          {badge}
        </Badge>
      ))}
      {/* 放进了盒子的话，主人点一下打开那个盒子；多层嵌套时显示完整路径 */}
      {detail.area && (
        <Badge asChild={!guest} variant="secondary" className={badgeTouch}>
          {guest ? (
            detail.areaPath.length > 0
              ? detail.areaPath.map((entry) => entry.name).join(BOX_PATH_SEP)
              : detail.area.name
          ) : (
            <Link href={boxHref(detail.area.id)}>
              {detail.areaPath.length > 0
                ? detail.areaPath.map((entry) => entry.name).join(BOX_PATH_SEP)
                : detail.area.name}
            </Link>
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
