import { describe, expect, it } from "vitest";
import { SIZE_LIMITS } from "./config.ts";
import {
  PEEK,
  PEEK_CLASS,
  ROW,
  ROW_CLASS,
  SHELF_HMIN,
  SHELF_ROW_CLASS,
  SLOT,
  cardSizes,
  fitContainClass,
  frameSizes,
  peekSizes,
  planRow,
  rowSlotRatio,
  slotRatioFor,
  type RowPlan,
} from "./layout.ts";

describe("栏位的形状按类别来定", () => {
  it("书的模板 7:10，唱片的模板是方的，其余的都是 3:4", () => {
    expect(slotRatioFor("book")).toBe(0.7);
    expect(slotRatioFor("music")).toBe(1);
    expect(slotRatioFor("game")).toBe(0.75);
    // 自建的模板是随机编号，没选类别时没有模板
    expect(slotRatioFor("3f2a9c1e")).toBe(0.75);
    expect(slotRatioFor(null)).toBe(0.75);
    expect(slotRatioFor(undefined)).toBe(0.75);
  });

  it("一行里超过一半是同一种形状就用它", () => {
    expect(rowSlotRatio([0.7, 0.7, 0.7])).toBe(0.7);
    expect(rowSlotRatio([1, 1, 0.75])).toBe(1);
    // 正好一半不算多数
    expect(rowSlotRatio([1, 0.7])).toBe(SLOT.default);
    expect(rowSlotRatio([1, 1, 0.75, 0.75])).toBe(SLOT.default);
  });

  it("混着几类、谁也不占多数，或者什么都没有时，用默认的 3:4", () => {
    expect(rowSlotRatio([1, 0.7, 0.75])).toBe(SLOT.default);
    expect(rowSlotRatio([])).toBe(SLOT.default);
    expect(rowSlotRatio([null, undefined])).toBe(SLOT.default);
  });

  it("一张卡片的那一行用它自己的形状", () => {
    expect(planRow([{ slot: 1 }])).toEqual({ ratio: 1, n: 1, units: "1.000" });
    expect(planRow([{ slot: 0.7 }, { slot: 0.7 }, { slot: 0.75 }])).toEqual({
      ratio: 0.7,
      n: 3,
      units: "2.100",
    });
  });
});

describe("一行卡片的数字", () => {
  // 把类名里的一条拆成“断点:属性:值”，比如 sm:[--hmin:180px] 拆成 sm:--hmin:180px
  const parse = (classes: string) =>
    classes.split(" ").map((token) => {
      const open = token.indexOf("[");
      const [property, value] = token.slice(open + 1, -1).split(":");
      return `${token.slice(0, open)}${property}:${value}`;
    });

  it("写在类名上的数字和 ROW 里的一致：Tailwind 只认写在源码里的类名，两处要一起改", () => {
    const put = (prefix: string, { hmin, hmax, gap }: (typeof ROW)[keyof typeof ROW]) => [
      `${prefix}--hmin:${hmin}px`,
      `${prefix}--hmax:${hmax}px`,
      `${prefix}--gap:${gap}px`,
    ];
    expect(parse(ROW_CLASS)).toEqual([
      ...put("", ROW.base),
      "--pad:0px",
      ...put("sm:", ROW.sm),
      ...put("lg:", ROW.lg).slice(0, 2),
    ]);
  });

  it("陈列架的那一行多了卡片外面的留白；手机上的最小高度更低，三张卡片放得下同一行", () => {
    expect(parse(SHELF_ROW_CLASS)).toEqual(
      parse(ROW_CLASS).map((entry) =>
        entry === "--pad:0px"
          ? "--pad:16px"
          : entry === `--hmin:${ROW.base.hmin}px`
            ? `--hmin:${SHELF_HMIN}px`
            : entry,
      ),
    );
    // 手机上栏位的宽度是 390 - 32（页边的留白）- 24（陈列架自己的留白）；三张 3:4 的卡片，连同外面的留白和间隔放得下
    const rowWidth = 390 - 32 - 24;
    const three = 3 * (0.75 * SHELF_HMIN + 16) + 2 * ROW.base.gap;
    expect(three).toBeLessThanOrEqual(rowWidth);
  });

  it("高度只会越来越大，范围不会倒过来", () => {
    expect(ROW.base.hmin).toBeLessThanOrEqual(ROW.sm.hmin);
    expect(ROW.sm.hmin).toBeLessThanOrEqual(ROW.lg.hmin);
    for (const { hmin, hmax } of Object.values(ROW)) expect(hmin).toBeLessThan(hmax);
  });

  describe("卡片上的 sizes", () => {
    // 一行 n 张同样形状的卡片
    const row = (n: number, slot: number = SLOT.default) =>
      planRow(Array.from({ length: n }, () => ({ slot })));

    // 把 sizes 拆成“到多宽的屏为止：栏位多宽”，最后一段没有上限
    const parse = (sizes: string) =>
      sizes.split(", ").map((part) => {
        const match = /^(?:\(max-width: (\d+)px\) )?(\d+)px$/.exec(part)!;
        return [Number(match[1] ?? Infinity), Number(match[2])] as const;
      });

    it("一张卡片、卡片少时栏位撑到最大：按各个屏宽下栏位的最大宽度写，最后一段不带条件", () => {
      expect(cardSizes(row(1))).toBe("(max-width: 639px) 195px, (max-width: 1023px) 210px, 225px");
      // 手机上（到 479 为止）两张方卡片撑不满一行，比 260 窄；再宽的屏上就撑到最大了
      expect(cardSizes(row(2, SLOT.music))).toBe(
        "(max-width: 479px) 235px, (max-width: 639px) 260px, (max-width: 1023px) 280px, 300px",
      );
      // 三张书：到 479 为止撑不满，到 639 为止才撑满
      expect(cardSizes(row(3, SLOT.book))).toBe(
        "(max-width: 479px) 154px, (max-width: 639px) 182px, (max-width: 1023px) 196px, 210px",
      );
    });

    it("卡片一多，栏位退回最小高度，sizes 跟着变小", () => {
      // 一页 60 张 3:4 的卡片：手机上高度是最小的 148，宽 111；平板上 180，宽 135。电脑上没有屏宽上限，照最大的报
      expect(cardSizes(row(60))).toBe("(max-width: 639px) 111px, (max-width: 1023px) 135px, 225px");
      // 陈列架上手机的最小高度更低（SHELF_HMIN）
      expect(cardSizes(row(60), "shelf")).toBe("(max-width: 639px) 90px, (max-width: 1023px) 135px, 225px");
    });

    it("每一段报的都不比那一段里真正画出来的栏位窄", () => {
      // 照 globals.css 里 .cover-row 的办法算：行宽是屏宽减去页边的留白（见 pageShellClass），陈列架还有自己的留白
      const drawn = (plan: RowPlan, viewport: number, shelf: boolean) => {
        const range = viewport < 640 ? "base" : viewport < 1024 ? "sm" : "lg";
        const { hmin, hmax, gap } = ROW[range];
        const width = viewport - (range === "base" ? 32 : range === "sm" ? 48 : 64) - (shelf ? 24 : 0);
        const filled = (width - (plan.n - 1) * gap - plan.n * (shelf ? 16 : 0)) / (plan.n * plan.ratio) - 1;
        const lowest = shelf && range === "base" ? SHELF_HMIN : hmin;
        return Math.min(hmax, Math.max(lowest, filled)) * plan.ratio;
      };
      for (const shelf of [false, true]) {
        for (const [n, slot] of [[1, 0.75], [2, 1], [3, 0.7], [4, 0.75], [7, 1], [60, 0.75]] as const) {
          const plan = row(n, slot);
          for (const [limit, declared] of parse(cardSizes(plan, shelf ? "shelf" : "tile"))) {
            for (const viewport of [320, 360, 390, 430, 479, 480, 560, 639, 640, 768, 820, 1023, 1024, 1280, 1440, 2560]) {
              if (viewport > limit) continue;
              const label = `${n} 张 ${slot} 的卡片，${shelf ? "陈列架" : "网格"}，屏宽 ${viewport}`;
              expect(drawn(plan, viewport, shelf), label).toBeLessThanOrEqual(declared);
            }
          }
        }
      }
    });

    it("手机上卡片一多，三倍屏取的是卡片图，不是中图", () => {
      // 3:4 的卡片图是 480 像素宽（长边 640），缩略图是 240：手机上（到 639 为止都按最宽的算）报的宽度乘三要落在两者之间
      const [, phone] = parse(cardSizes(row(60))).at(-2)!;
      expect(phone * 3).toBeGreaterThan(SIZE_LIMITS.thumb * SLOT.default - 1);
      expect(phone * 3).toBeLessThanOrEqual(SIZE_LIMITS.card * SLOT.default);
    });
  });

  it("详情页画框的 sizes：手机上差不多占满一栏，电脑上宽度按形状来", () => {
    expect(frameSizes(0.75)).toBe("(max-width: 1023px) 92vw, 390px");
    expect(frameSizes(1)).toBe("(max-width: 1023px) 92vw, 520px");
  });
});

describe("盒子卡片上露出来的封面", () => {
  it("类名里的高度和 PEEK 里的一致：类名是一字一字写在源码里的，改了数字两处要一起改", () => {
    expect(PEEK_CLASS).toBe(
      `[--peek:${PEEK.base}px] sm:[--peek:${PEEK.sm}px] h-(--peek)`,
    );
  });

  it("手机上比电脑上矮，但也不能矮得认不出是什么", () => {
    expect(PEEK.base).toBeLessThan(PEEK.sm);
    expect(PEEK.base).toBeGreaterThanOrEqual(56);
  });

  it("sizes 照露出来的高度写", () => {
    expect(peekSizes(0.75)).toBe("(max-width: 639px) 54px, 69px");
    expect(peekSizes(1)).toBe("(max-width: 639px) 72px, 92px");
  });
});

describe("非标准比例图片在栏位/画框内居中贴合", () => {
  it("横图、方图或同比例图优先撑满宽并居中；竖长图优先撑满高并居中", () => {
    // 3:4 栏位里：横图（16:9）与方图（1:1）按宽撑满、垂直居中
    expect(fitContainClass({ width: 1600, height: 900 }, 0.75)).toContain("w-full h-auto");
    expect(fitContainClass({ width: 600, height: 600 }, 0.75)).toContain("w-full h-auto");
    expect(fitContainClass({ width: 600, height: 800 }, 0.75)).toContain("w-full h-auto");
    // 3:4 栏位里：更瘦的竖图（Switch 封面 352x570、200x300）按高撑满、水平居中
    expect(fitContainClass({ width: 352, height: 570 }, 0.75)).toContain("h-full w-auto");
    expect(fitContainClass({ width: 200, height: 300 }, 0.75)).toContain("h-full w-auto");
    // 始终完整显示并居中，不沉底
    expect(fitContainClass({ width: 1600, height: 900 }, 0.75)).toContain("object-contain object-center");
    expect(fitContainClass({ width: 352, height: 570 }, 0.75)).toContain("object-contain object-center");
  });
});
