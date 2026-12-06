import { describe, expect, it } from "vitest";
import { hasHan, splitNames, workNames } from "./names.ts";

describe("哪个是中文名", () => {
  it("带汉字的算中文名，数字、拉丁字母混在里面也算；只有数字、字母、假名的不算", () => {
    expect(hasHan("侠盗猎车手5")).toBe(true);
    expect(hasHan("超级马力欧3D世界")).toBe(true);
    expect(hasHan("塞尔达传说")).toBe(true);
    expect(hasHan("GTA5")).toBe(false);
    expect(hasHan("SSX3")).toBe(false);
    expect(hasHan("2017")).toBe(false);
    expect(hasHan("ポケモン")).toBe(false);
    expect(hasHan("")).toBe(false);
  });

  it("第一个带汉字的是中文名，其余的照原来的先后都是别名；另一个中文叫法也算别名", () => {
    expect(splitNames(["侠盗猎车手5", "GTA5", "GTA V"])).toEqual({
      chineseName: "侠盗猎车手5",
      aliases: ["GTA5", "GTA V"],
    });
    expect(splitNames(["超级马力欧兄弟", "超级马里奥兄弟"])).toEqual({
      chineseName: "超级马力欧兄弟",
      aliases: ["超级马里奥兄弟"],
    });
    expect(splitNames(["哈迪斯"])).toEqual({ chineseName: "哈迪斯", aliases: [] });
  });

  it("一个带汉字的都没有就没有中文名，照旧都算别名", () => {
    expect(splitNames(["SSX3"])).toEqual({ chineseName: null, aliases: ["SSX3"] });
    expect(splitNames(["EAFC25", "FC25"])).toEqual({ chineseName: null, aliases: ["EAFC25", "FC25"] });
    expect(splitNames([])).toEqual({ chineseName: null, aliases: [] });
  });

  it("中文名没写在最前面的也认得出来，别名的先后不变", () => {
    expect(splitNames(["BotW", "旷野之息", "塞尔达传说"])).toEqual({
      chineseName: "旷野之息",
      aliases: ["BotW", "塞尔达传说"],
    });
  });
});

describe("标题下面显示的一行", () => {
  it("中文名在前，别名跟在后面；没有中文名的只有别名，什么都没有的是空的", () => {
    expect(workNames({ chineseName: "侠盗猎车手5", aliases: ["GTA5", "GTA V"] })).toEqual([
      "侠盗猎车手5",
      "GTA5",
      "GTA V",
    ]);
    expect(workNames({ chineseName: null, aliases: ["SSX3"] })).toEqual(["SSX3"]);
    expect(workNames({ chineseName: null, aliases: [] })).toEqual([]);
  });

  it("交回的是新数组，改它不会动到原来的别名", () => {
    const aliases = ["GTA5"];
    const names = workNames({ chineseName: null, aliases });
    names.push("改了");
    expect(aliases).toEqual(["GTA5"]);
  });
});
