// 列表里卡片的栏位。栏位是固定大小的：一行里的栏位都一样，图片在里面按比例缩放，
// 贴着长边或者宽边尽量填满，不拉伸、不裁切。
// 栏位的形状按类别用的模板来定，模板没说的用默认的 3:4；高度按这一行的宽度现算（见 globals.css 的 .cover-row），
// 东西少时撑大，东西多时退回最小高度。

/** 模板没说栏位是什么形状时用的宽高比（宽 ÷ 高）。游戏盒有瘦有胖；自建的类别（手办、乐高这些）和没选类别的多半是照片，都是 3:4 */
export const DEFAULT_SLOT = 0.75;

/**
 * 封面栏位的几种形状（宽 ÷ 高），自己建的类别在它的“字段”里挑，挑的数记在 template_fields 的 slot 上。
 * 预制的类别（书籍、唱片、游戏）的形状写在自己的定义里（src/lib/templates/built-in.ts），用的也是这几个数，
 * src/lib/items/card-view.test.ts 盯着两处一致。hint 是挑选时旁边的说明。
 */
export const SLOT_SHAPES = [
  { ratio: DEFAULT_SLOT, label: "竖的", size: "3:4", hint: "照片多半是竖的，不挑也是它" },
  { ratio: 0.7, label: "书", size: "7:10", hint: "书的封面多半是这个形状" },
  { ratio: 1, label: "方", size: "1:1", hint: "唱片的封面是方的" },
] as const;

/** 这个宽高比是哪一种形状。对不上的（模板没说）都算第一种，也就是默认的竖的。 */
export function slotShape(ratio: number | null | undefined): (typeof SLOT_SHAPES)[number] {
  return SLOT_SHAPES.find((shape) => shape.ratio === ratio) ?? SLOT_SHAPES[0];
}

/**
 * 一个类别里栏位的形状：模板说了按它说的（见 src/lib/templates/definition.ts 的 TemplateDef 的 slot，
 * 书籍是 7:10，唱片是方的），没说的和没选类别的按默认的 3:4。
 * 这里只看“说了多少”，不认是哪个模板：images 不依赖 templates。
 */
export function slotRatioOf(template: { slot?: number } | null | undefined): number {
  return template?.slot ?? DEFAULT_SLOT;
}

/**
 * 一行卡片的栏位形状。栏位要一样大，所以一行只能有一种形状：
 * 超过一半的卡片是同一种形状就用它；混着几类、谁也不占多数时用默认的 3:4。
 */
export function rowSlotRatio(
  slots: ReadonlyArray<number | null | undefined>,
): number {
  const counts = new Map<number, number>();
  for (const slot of slots) {
    if (slot !== null && slot !== undefined) counts.set(slot, (counts.get(slot) ?? 0) + 1);
  }
  const [best, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  return best !== undefined && count > slots.length / 2 ? best : DEFAULT_SLOT;
}

/** 一行卡片的栏位：什么形状、有几张、宽度一共是多少（以高度为 1）。 */
export interface RowPlan {
  ratio: number;
  n: number;
  units: string;
}

/** 按这一行的卡片定栏位。cards 按卡片的先后，每张带着它那个类别的栏位形状（见 slotRatioOf）。 */
export function planRow(cards: ReadonlyArray<{ slot: number } | null | undefined>): RowPlan {
  const ratio = rowSlotRatio(cards.map((card) => card?.slot));
  // 留三位小数就够了：高度上差不到一个像素
  return { ratio, n: cards.length, units: (cards.length * ratio).toFixed(3) };
}

type Breakpoint = "base" | "sm" | "lg";

/**
 * 各个屏宽下栏位高度的范围，以及卡片之间的间隔，单位是 CSS 像素。
 * 电脑上最小的高度比平板高出一截：屏宽了，栏位不再撑大，东西多的盒子每一张都是这个高度。
 * 一张书封面在电脑上是 144x216 像素，再小就像在翻目录卡片，不像在看自己心爱的东西。
 */
export const ROW: Record<Breakpoint, { hmin: number; hmax: number; gap: number }> = {
  base: { hmin: 148, hmax: 260, gap: 8 },
  sm: { hmin: 180, hmax: 280, gap: 12 },
  lg: { hmin: 240, hmax: 300, gap: 12 },
};

/**
 * 把上面这张表写成类名，放在排卡片的那一行上。
 * Tailwind 只认写在源码里的完整类名，所以数字在这里再写一遍；layout.test.ts 盯着两处是不是一致。
 * --pad 是每张卡片在栏位外面另外占的宽度，网格里没有。
 */
export const ROW_CLASS = [
  "[--hmin:148px] [--hmax:260px] [--gap:8px] [--pad:0px]",
  "sm:[--hmin:180px] sm:[--hmax:280px] sm:[--gap:12px]",
  "lg:[--hmin:240px] lg:[--hmax:300px]",
].join(" ");

// 陈列架手机上栏位的最小高度：每张卡片外面还占 16 像素的留白，最小高度比网格里低，三张卡片才放得下同一行
export const SHELF_HMIN = 120;

/**
 * 陈列架的那一行：高度和间隔同上，只是每张卡片外面另外占 16 像素的留白（卡片左右各 8 像素），
 * 手机上的最小高度更低（见 SHELF_HMIN）。
 * 和 ROW_CLASS 一样必须把完整的类名写在这里，不能拼出来：Tailwind 只认写在源码里的完整类名。
 */
export const SHELF_ROW_CLASS =
  "[--hmin:120px] [--hmax:260px] [--gap:8px] [--pad:16px] sm:[--hmin:180px] sm:[--hmax:280px] sm:[--gap:12px] lg:[--hmin:240px] lg:[--hmax:300px]";

const px = (value: number) => `${Math.round(value)}px`;

/** 首页的盒子卡片上，从盒子里露出来的封面有多高。它们下面一小截挡在盒子的正面后面，看不见。 */
export const PEEK = { base: 72, sm: 92 } as const;

/**
 * 和 PEEK 对应的类名，放在露出来的那一排封面上：高度写进 --peek，每张封面的宽度按它和自己的形状算（见 box-tile.tsx）。
 * 必须一个字一个字写在这儿，不能由上面的数字拼出来：Tailwind 只认写在源码里的完整类名，拼出来的它看不见，样式根本不会生成。
 * layout.test.ts 盯着这里的数字和 PEEK 是不是一致。
 */
export const PEEK_CLASS = "[--peek:72px] sm:[--peek:92px] h-(--peek)";

/** 盒子卡片上露出来的封面的 sizes：比列表里的卡片小得多，照实写，浏览器才不会去取大图。 */
export function peekSizes(slot: number): string {
  return [`(max-width: 639px) ${px(PEEK.base * slot)}`, px(PEEK.sm * slot)].join(", ");
}

/**
 * sizes 里分几段写：每一段到多宽的屏为止，这一段上栏位高度的范围取 ROW 的哪一行。
 * 640 和 1024 是高度范围变的那两处。手机上再多分一段：手机是最常用的一档屏，报得准一些，
 * 一页里卡片多的时候浏览器才取得到卡片图（见 src/lib/images/config.ts 的 SIZE_LIMITS）。
 */
const VIEW_STEPS = [
  { width: 479, range: "base" },
  { width: 639, range: "base" },
  { width: 1023, range: "sm" },
] as const;

/**
 * 屏宽到 viewport 为止，这一行里栏位最宽是多少（CSS 像素）。
 * 算法和 globals.css 里 .cover-row 给栏位定高度的一样，只是行宽按这一段里最宽的屏算：屏越窄，栏位只会越窄。
 * 页边的留白、滚动条，还有陈列架两边的留白都没扣，算出来的只会比真正画出来的宽一点。
 */
function widestSlot(plan: RowPlan, viewport: number, range: Breakpoint, shelf: boolean): number {
  const { hmin, hmax, gap } = ROW[range];
  const filled = (viewport - (plan.n - 1) * gap) / (plan.n * plan.ratio) - 1;
  const lowest = shelf && range === "base" ? SHELF_HMIN : hmin;
  return Math.round(Math.min(hmax, Math.max(lowest, filled)) * plan.ratio);
}

/**
 * 列表卡片上的 sizes：这一行的栏位在各个屏宽下最宽是多少。
 * 浏览器按它从 srcset 里挑一档，写小了会挑到不清楚的，所以每一段都往大了报。
 * 栏位的高度是按这一行的宽度现算的：卡片多时退回最小高度，卡片少时才撑大。所以要看这一行有几张卡片，
 * 不能一律按最大的报：一页几十张时栏位就是最小的那个，照最大的报，手机上会去取中图。
 * 电脑那一行没有屏宽上限，按高度的上限算。
 */
export function cardSizes(plan: RowPlan, variant: "tile" | "shelf" = "tile"): string {
  const shelf = variant === "shelf";
  const steps = VIEW_STEPS.map(({ width, range }) => ({
    condition: `(max-width: ${width}px) `,
    size: widestSlot(plan, width, range, shelf),
  }));
  // 前后两段报的一样宽的只留后面那一段：它的范围大，把前面那段包了进去
  const kept = steps.filter((step, i) => steps[i + 1]?.size !== step.size);
  return [
    ...kept.map((step) => `${step.condition}${px(step.size)}`),
    px(ROW.lg.hmax * plan.ratio),
  ].join(", ");
}

// 电脑上详情页画框最高多少，和 photo-gallery.tsx 里写在类名上的那个数要一致
const FRAME_HEIGHT = 520;
// 电脑上放画框的那一栏有多宽：item-body.tsx 的外框最宽是 72rem，两边各留 2rem，图片这一栏占一半
const FRAME_WIDTH = 544;

/**
 * 详情页画框里那张图的 sizes：手机上画框差不多占满一栏（最宽 92vw）；
 * 电脑上画框贴着图、按图的形状来，横的图最宽就是这一栏；方的和竖的图宽不到这一栏，是画框最高的那个高度乘形状。
 */
export function frameSizes(aspect: number): string {
  return `(max-width: 1023px) 92vw, ${Math.round(Math.min(FRAME_WIDTH, FRAME_HEIGHT * aspect))}px`;
}

/**
 * 一张图自己的形状（宽高比，宽 ÷ 高）。列表的卡片（collection/item-card.tsx）、首页盒子里露出来的封面（boxes/box-tile.tsx）
 * 和详情页的画框（item-detail/photo-gallery.tsx）都按它给图定大小：图放在正好是它自己形状的一层里，圆角、细线和影子贴着图的轮廓。
 * 库里没记着尺寸（宽或高是 0）时用 fallback，比如栏位的形状。
 */
export function imageAspect(image: { width: number; height: number }, fallback: number): number {
  return image.width > 0 && image.height > 0 ? image.width / image.height : fallback;
}
