import { describe, expect, it } from "vitest";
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

  it("卡片上的 sizes 按各个屏宽下栏位的最大宽度写，最后一段不带条件", () => {
    expect(cardSizes(0.75)).toBe("(max-width: 639px) 195px, (max-width: 1023px) 210px, 225px");
    expect(cardSizes(1)).toBe("(max-width: 639px) 260px, (max-width: 1023px) 280px, 300px");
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
