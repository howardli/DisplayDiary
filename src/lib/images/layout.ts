// 列表里卡片的栏位。栏位是固定大小的：一行里的栏位都一样，图片在里面按比例缩放，
// 贴着长边或者宽边尽量填满，不拉伸、不裁切。
// 栏位的形状按类别用的模板来定；高度按这一行的宽度现算（见 globals.css 的 .cover-row），东西少时撑大，东西多时退回最小高度。

/** 栏位的宽高比（宽 ÷ 高）。 */
export const SLOT = {
  // 书多半是这个比例，比如 347x500 的封面
  book: 0.7,
  // 唱片是方的
  music: 1,
  // 游戏盒有瘦有胖；自建的类别（手办、乐高这些）和没选类别的多半是照片。都用 3:4
  default: 0.75,
} as const;

/**
 * 一个类别里栏位的形状，按它用的模板来定：用书籍模板的（书、画册）是 7:10，
 * 用唱片模板的是方的，其余的（游戏、自建的模板、没选类别的）是 3:4。
 */
export function slotRatioFor(templateId: string | null | undefined): number {
  if (templateId === "book") return SLOT.book;
  if (templateId === "music") return SLOT.music;
  return SLOT.default;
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
  return best !== undefined && count > slots.length / 2 ? best : SLOT.default;
}

/** 一行卡片的栏位：什么形状、有几张、宽度一共是多少（以高度为 1）。 */
export interface RowPlan {
  ratio: number;
  n: number;
  units: string;
}

/** 按这一行的卡片定栏位。cards 按卡片的先后，每张带着它那个类别的栏位形状（见 slotRatioFor）。 */
export function planRow(cards: ReadonlyArray<{ slot: number } | null | undefined>): RowPlan {
  const ratio = rowSlotRatio(cards.map((card) => card?.slot));
  // 留三位小数就够了：高度上差不到一个像素
  return { ratio, n: cards.length, units: (cards.length * ratio).toFixed(3) };
}

type Breakpoint = "base" | "sm" | "lg";

/** 各个屏宽下栏位高度的范围，以及卡片之间的间隔，单位是 CSS 像素。 */
export const ROW: Record<Breakpoint, { hmin: number; hmax: number; gap: number }> = {
  base: { hmin: 148, hmax: 260, gap: 8 },
  sm: { hmin: 180, hmax: 280, gap: 12 },
  lg: { hmin: 210, hmax: 300, gap: 12 },
};

/**
 * 把上面这张表写成类名，放在排卡片的那一行上。
 * Tailwind 只认写在源码里的完整类名，所以数字在这里再写一遍；layout.test.ts 盯着两处是不是一致。
 * --pad 是每张卡片在栏位外面另外占的宽度，网格里没有。
 */
export const ROW_CLASS = [
  "[--hmin:148px] [--hmax:260px] [--gap:8px] [--pad:0px]",
  "sm:[--hmin:180px] sm:[--hmax:280px] sm:[--gap:12px]",
  "lg:[--hmin:210px] lg:[--hmax:300px]",
].join(" ");

// 陈列架手机上栏位的最小高度：每张卡片外面还占 16 像素的留白，最小高度比网格里低，三张卡片才放得下同一行
export const SHELF_HMIN = 120;

/**
 * 陈列架的那一行：高度和间隔同上，只是每张卡片外面另外占 16 像素的留白（卡片左右各 8 像素），
 * 手机上的最小高度更低（见 SHELF_HMIN）。
 * 和 ROW_CLASS 一样必须把完整的类名写在这里，不能拼出来：Tailwind 只认写在源码里的完整类名。
 */
export const SHELF_ROW_CLASS =
  "[--hmin:120px] [--hmax:260px] [--gap:8px] [--pad:16px] sm:[--hmin:180px] sm:[--hmax:280px] sm:[--gap:12px] lg:[--hmin:210px] lg:[--hmax:300px]";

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
 * 列表卡片上的 sizes：各个屏宽下栏位最宽是多少（高度按上限算）。
 * 浏览器按它从 srcset 里挑一档，写小了会挑到不清楚的，所以宁可写大一点。
 */
export function cardSizes(slot: number): string {
  return [
    `(max-width: 639px) ${px(ROW.base.hmax * slot)}`,
    `(max-width: 1023px) ${px(ROW.sm.hmax * slot)}`,
    px(ROW.lg.hmax * slot),
  ].join(", ");
}

// 电脑上详情页画框的高度，和 photo-gallery.tsx 里写在类名上的那个数要一致
const FRAME_HEIGHT = 520;

/** 详情页画框的 sizes：手机上画框差不多占满一栏（最宽 92vw）；电脑上高度固定，宽度按形状来。 */
export function frameSizes(slot: number): string {
  return `(max-width: 1023px) 92vw, ${Math.round(FRAME_HEIGHT * slot)}px`;
}

/**
 * 固定比例栏位或画框内按原比例完整居中展示图片时的宽高类名（配合外层 flex items-center justify-center）：
 * 按图片与容器的宽高比决定优先撑满宽还是撑满高（不拉伸、不裁切，小图也能等比放大到贴合栏位），
 * 让图片的圆角和阴影直接贴在真实轮廓上，列表里不同比例的图片放在一起更协调。
 */
export function fitContainClass(
  image: { width: number; height: number },
  slot: number,
): string {
  const ratio = image.height > 0 ? image.width / image.height : slot;
  return ratio >= slot
    ? "w-full h-auto max-h-full min-h-0 min-w-0 object-contain object-center"
    : "h-full w-auto max-w-full min-h-0 min-w-0 object-contain object-center";
}
