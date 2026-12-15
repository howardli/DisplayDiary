// 把藏品查询出来的一行整理成界面用的卡片数据（ItemCard）：算好中文名/别名的展示截断、栏位形状、角标、署名和副标题，
// 以及标题下那一行怎么写（cardCaption）。纯函数，不查数据库，卡片列表（queries/cards.ts）和盒子概览（areas/queries.ts）共用。
import { slotRatioFor } from "../images/layout.ts";
import type { TemplateSet } from "../templates/model.ts";
import { badgeLabels, bylineLabel, subtitleLabel } from "../templates/values.ts";
import { workNames } from "../works/names.ts";
import type { CardCover, ItemCard } from "./types.ts";

/** 查询返回的一行原始卡片数据。 */
export interface CardRow {
  id: string;
  title: string;
  category: string;
  // 藏品所在类别用的模板。有藏品在用的类别不能删，所以总有值
  categoryTemplateId: string | null;
  lostAt: string | null;
  shared: boolean;
  areaId: string | null;
  editionAttributes: Record<string, unknown> | null;
  workAttributes: Record<string, unknown> | null;
  workChineseName: string | null;
  workAliases: string[] | null;
  cover: CardCover | null;
  photoCount: number;
}

/** 查出来的一行变成一张卡片：角标、副标题按类别用的模板算。 */
export function toCard(row: CardRow, templates: TemplateSet): ItemCard {
  const template = templates.def(row.categoryTemplateId);
  const attributes = row.editionAttributes;
  return {
    id: row.id,
    title: row.title,
    // 自由添加的藏品没有作品，也就没有中文名和别名。卡片窄，名字只放前两个：中文名和最常用的那个别名
    chineseName: row.workChineseName ?? null,
    aliases: row.workAliases?.slice(0, row.workChineseName ? 1 : 2) ?? [],
    category: row.category,
    lostAt: row.lostAt,
    shared: row.shared,
    // 没有照片的藏品用版本的官方封面，版本没有再用作品的。查询里已经按这个先后取好了
    cover: row.cover ?? null,
    // 栏位的形状跟着类别用的模板走
    slot: slotRatioFor(template?.id),
    photoCount: row.photoCount,
    badges: template ? badgeLabels(template, attributes) : [],
    byline: template ? bylineLabel(template, row.workAttributes) : "",
    subtitle: template ? subtitleLabel(template, row.workAttributes, attributes) : "",
  };
}

/**
 * 卡片标题下那一行的字（见 src/components/collection/item-card.tsx），分两段：
 * - text：哪儿都显示。中文名、别名、署名（谁做的）。没有署名时，副标题接在中文名后面，也在这一段里。
 * - wideTail：只在放得下的屏（平板、电脑）上接在 text 后面的那一段，也就是有署名时的副标题。
 * 手机上一张卡片只有一百来点宽，有署名时只写到署名：接在后面的几个字放不下，只剩一截省略号。
 */
export function cardCaption(item: ItemCard): { text: string; wideTail: string } {
  const names = workNames(item).join(" / ");
  if (item.byline === "") {
    return { text: [names, item.subtitle].filter(Boolean).join(" · "), wideTail: "" };
  }
  return { text: [names, item.byline].filter(Boolean).join(" · "), wideTail: item.subtitle };
}
