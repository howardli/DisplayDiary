// 详情页标题下面的一行徽标（见 ../page.tsx）：已经不在手里的、形态、版本上的小标签、所在的盒（点开那个盒子）、
// 标签（点了去看打着同一个标签的藏品）。只能在服务器端渲染，不改东西。
import Link from "next/link";
import { TagIcon } from "lucide-react";
import { cn } from "cn";
import { boxHref } from "@/lib/areas/links";
import { Badge } from "@/components/ui/badge";
import { buildUrl } from "@/lib/items/filters";
import type { ItemDetail } from "@/lib/items/types";
import { FORMAT_LABELS, type Format, type TemplateDef } from "@/lib/templates/definition";
import { badgeLabels } from "@/lib/templates/values";

// 徽标平时只有 24 点高；触屏上高一点，点得中
const badgeTouch = "pointer-coarse:min-h-8";

/** 标题下面排成一行的那几个徽标。template 是这件藏品所在类别用的模板，format 是版本的形态。 */
export function ItemBadges({
  detail,
  template,
  format,
}: {
  detail: ItemDetail;
  template: TemplateDef;
  format: Format | null;
}) {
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
      {/* 放进了盒子的话，点一下打开那个盒子 */}
      {detail.area && (
        <Badge asChild variant="secondary" className={badgeTouch}>
          <Link href={boxHref(detail.area.id)}>{detail.area.name}</Link>
        </Badge>
      )}
      {/* 点一下标签，到首页看打着同一个标签的藏品 */}
      {detail.tags.map((tag) => (
        <Badge key={tag.id} asChild variant="secondary" className={badgeTouch}>
          <Link href={buildUrl("/", { tag: tag.name })}>
            <TagIcon />
            {tag.name}
          </Link>
        </Badge>
      ))}
    </div>
  );
}
