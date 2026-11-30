import { describe, expect, it } from "vitest";
import { aliasesBy, parseAliases } from "./aliases.ts";
import { titleKey } from "./launchbox.ts";

describe("别名清单", () => {
  it("每行一个作品：等号前面是原名，后面是别名，先后照清单里的来", () => {
    expect(
      parseAliases(
        [
          "# 注释不算",
          "",
          "[动作冒险]",
          "Grand Theft Auto III = 侠盗猎车手3, GTA3",
          "Grand Theft Auto V = 侠盗猎车手5，GTA5, GTA V",
        ].join("\n"),
      ),
    ).toEqual([
      { title: "Grand Theft Auto III", aliases: ["侠盗猎车手3", "GTA3"] },
      { title: "Grand Theft Auto V", aliases: ["侠盗猎车手5", "GTA5", "GTA V"] },
    ]);
  });

  it("前后的空白去掉，空着的别名不算，重复的只留第一个（不分大小写）；全角的等号也认", () => {
    expect(parseAliases("  Hades  ＝  哈迪斯 , , HADES, hades  ")).toEqual([
      { title: "Hades", aliases: ["哈迪斯", "HADES"] },
    ]);
  });

  it("什么都没有的清单是空的", () => {
    expect(parseAliases("# 只有注释\n\n[分组]\n")).toEqual([]);
  });

  it("写错的行报出是第几行", () => {
    expect(() => parseAliases("[分组]\nHades 哈迪斯")).toThrow("第 2 行没有“=”");
    expect(() => parseAliases(" = 哈迪斯")).toThrow("第 1 行等号前面没有写作品名");
    expect(() => parseAliases("Hades = 哈迪斯\nPortal = , ")).toThrow("第 2 行“Portal”后面没有写别名");
    expect(() => parseAliases("Hades = 哈迪斯\n# 注释\nhades = 地狱")).toThrow(
      "第 3 行和第 1 行是同一个作品：hades",
    );
  });
});

describe("按作品找别名", () => {
  const entries = parseAliases("Final Fantasy VII = 最终幻想7, FF7\nHades = 哈迪斯");

  it("名字怎么算同一个作品由 keyOf 说了算，对的时候不认大小写、标点", () => {
    const aliases = aliasesBy(entries, titleKey);

    expect(aliases.get(titleKey("Final Fantasy 7"))).toEqual(["最终幻想7", "FF7"]);
    expect(aliases.get(titleKey("hades"))).toEqual(["哈迪斯"]);
    expect(aliases.get(titleKey("Portal"))).toBeUndefined();
  });

  it("两行按 keyOf 是同一个作品时报错", () => {
    expect(() =>
      aliasesBy([...entries, { title: "Final Fantasy 7", aliases: ["FFVII"] }], titleKey),
    ).toThrow("“Final Fantasy VII”和“Final Fantasy 7”是同一个作品");
  });
});
