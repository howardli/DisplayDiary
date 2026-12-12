import { describe, expect, it } from "vitest";
import { builtInTemplate } from "@/lib/templates/built-in";
import { editionTileLines, formWorkNames, identitySummary, sourceLine } from "./work-summary";

describe("作品卡与版本卡片文案计算", () => {
  const game = builtInTemplate("game")!;
  const book = builtInTemplate("book")!;

  it("formWorkNames 返回中文名与别名", () => {
    expect(
      formWorkNames({ workChineseName: "塞尔达传说", workAliases: ["Zelda", "BOTW"] }),
    ).toEqual(["塞尔达传说", "Zelda", "BOTW"]);
    expect(formWorkNames({ workChineseName: null, workAliases: [] })).toEqual([]);
  });

  it("identitySummary 有版本行时只列作品文字字段，无版本行时把版本角标和副标题补上", () => {
    expect(
      identitySummary(
        book,
        { author: "刘慈欣" },
        { binding: "hardcover", publisher: "重庆出版社" },
        true,
      ),
    ).toBe("刘慈欣");
    expect(
      identitySummary(
        book,
        { author: "刘慈欣" },
        { binding: "hardcover", publisher: "重庆出版社" },
        false,
      ),
    ).toBe("刘慈欣 · 精装 · 重庆出版社");
  });

  it("sourceLine 按作品来源和版本状态拼出说明", () => {
    expect(sourceLine({ workSource: "catalog", editionSource: "catalog", mode: "existing" }, false)).toBe(
      "来自公共目录",
    );
    expect(sourceLine({ workSource: "catalog", editionSource: "own", mode: "underWork" }, false)).toBe(
      "来自公共目录 · 新填的版本",
    );
    expect(sourceLine({ workSource: "own", editionSource: "own", mode: "existing" }, true)).toBe(
      "这样东西是你自己录的",
    );
  });

  it("editionTileLines 缺角标时退回形态或“版本”", () => {
    expect(
      editionTileLines(game, {
        editionAttributes: { platform: ["switch"], editionName: "标准版", region: "jp" },
      }),
    ).toEqual(["Switch", "标准版 · 日版"]);
    expect(editionTileLines(game, { editionAttributes: { format: "digital" } })).toEqual([
      "数字",
      "",
    ]);
    expect(editionTileLines(game, { editionAttributes: {} })).toEqual(["版本", ""]);
    expect(editionTileLines(undefined, { editionAttributes: {} })).toEqual(["版本", ""]);
  });
});
