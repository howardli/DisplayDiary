import { describe, expect, it } from "vitest";
import {
  aliasProgress,
  aliasesBy,
  listedTitle,
  parseAliases,
  parseWithoutAliases,
  planApply,
  type AliasWork,
} from "./aliases.ts";
import { titleKey } from "../works/title-keys.ts";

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

describe("确认没有别名的名单", () => {
  it("每行一个作品名，分组标题、注释、空行都不算；名字前面加的反斜杠去掉", () => {
    expect(
      parseWithoutAliases(
        ["# 注释不算", "", "[各来源里都没查到中文名的]", "GRIS", "SOMA", "\\#Blud", "\\[the Sequence]"].join(
          "\n",
        ),
      ),
    ).toEqual(["GRIS", "SOMA", "#Blud", "[the Sequence]"]);
  });

  it("以反斜杠、#、[ 或空白开头的名字，写进名单时前面加一个反斜杠，读回来还是原来的名字", () => {
    const titles = ["Hades", "#Blud", "[the Sequence]", "\\Backslash"];
    expect(parseWithoutAliases(titles.map(listedTitle).join("\n"))).toEqual(titles);
  });

  it("同一个作品写了两行报错", () => {
    expect(() => parseWithoutAliases("GRIS\ngris")).toThrow(
      "名单第 2 行和第 1 行是同一个作品：gris",
    );
  });
});

describe("中文名核对到哪一步了", () => {
  const at = new Date("2026-12-04T10:00:00.000Z");
  const work = (title: string, extra: Partial<AliasWork> = {}): AliasWork => ({
    title,
    popularity: null,
    chineseName: null,
    aliases: [],
    checkedAt: null,
    ...extra,
  });
  const catalog = [
    work("Hades", { popularity: 900, chineseName: "哈迪斯", checkedAt: at }),
    // 只有英文缩写、没有中文名的也算有名字
    work("SSX 3", { popularity: 100, aliases: ["SSX3"], checkedAt: at }),
    work("GRIS", { popularity: 50, checkedAt: at }),
    work("SOMA", { popularity: 80, checkedAt: at }),
    work("Limbo", { popularity: 300 }),
    work("Braid", { popularity: 300 }),
    work("Journey"),
  ];

  it("有中文名或别名的是确认有，两样都没有、核对过的是确认没有，没核对过的才要核对，热度高的在前", () => {
    expect(aliasProgress(catalog)).toEqual({
      withNames: 2,
      confirmedNone: 2,
      // 一样热的（或者都没有热度的）名字在前的在前
      unchecked: [catalog[5], catalog[4], catalog[6]],
    });
  });
});

describe("--apply 要写什么", () => {
  const rows = [
    {
      id: "w1",
      title: "Hades",
      popularity: 1,
      chineseName: "哈迪斯",
      aliases: [],
      checkedAt: new Date(),
    },
    { id: "w2", title: "Limbo", popularity: 1, chineseName: null, aliases: [], checkedAt: null },
    {
      id: "w3",
      title: "Final Fantasy VII",
      popularity: 1,
      chineseName: null,
      aliases: [],
      checkedAt: null,
    },
    { id: "w4", title: "GRIS", popularity: 1, chineseName: null, aliases: [], checkedAt: null },
    { id: "w5", title: "SSX 3", popularity: 1, chineseName: null, aliases: [], checkedAt: null },
  ];

  it("清单里的换成新的中文名和别名，名单里的只记核对过；名字对得上就行，大小写、写法不必一模一样", () => {
    expect(
      planApply(
        rows,
        parseAliases("hades = 哈迪斯, 地狱\nFinal Fantasy 7 = 最终幻想7, FF7"),
        ["gris"],
        titleKey,
      ),
    ).toEqual({
      updates: [
        { workId: "w1", names: { chineseName: "哈迪斯", aliases: ["地狱"] } },
        { workId: "w3", names: { chineseName: "最终幻想7", aliases: ["FF7"] } },
        { workId: "w4", names: null },
      ],
      missing: [],
      both: [],
    });
  });

  it("清单里只有英文缩写的，写进去是没有中文名、别名是这些缩写", () => {
    const plan = planApply(rows, parseAliases("SSX 3 = SSX3, SSX"), [], titleKey);

    expect(plan.updates).toEqual([
      { workId: "w5", names: { chineseName: null, aliases: ["SSX3", "SSX"] } },
    ]);
  });

  it("目录里找不到的报出来；既有中文名或别名、又在名单里的以清单为准，只写一次", () => {
    const plan = planApply(rows, parseAliases("Hades = 哈迪斯\nP.T. = P.T."), ["hades", "SOMA"], titleKey);

    expect(plan.missing).toEqual(["P.T.", "SOMA"]);
    expect(plan.both).toEqual(["hades"]);
    expect(plan.updates).toEqual([
      { workId: "w1", names: { chineseName: "哈迪斯", aliases: [] } },
    ]);
  });

  it("清单里把同一个作品写了两行就报错", () => {
    expect(() =>
      planApply(rows, parseAliases("Final Fantasy VII = 最终幻想7\nFinal Fantasy 7 = FF7"), [], titleKey),
    ).toThrow("“Final Fantasy VII”和“Final Fantasy 7”是同一个作品，写了两行");
  });
});
