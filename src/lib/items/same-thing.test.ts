import { describe, expect, it } from "vitest";
import { BUILT_IN, FREE_TEMPLATE, type TemplateDef } from "@/lib/templates/registry";
import { chunkSpellings, fillBlanks, sameAttributes, sameThing, titleChunks, titleMatches } from "./same-thing";

const thing = (title: string, attributes: Record<string, unknown> = {}) => ({ title, attributes });

// 自己建的一个模板：手办。基本信息有厂商和一个单选、一个多选，版本层空着
const figure: TemplateDef = {
  ...FREE_TEMPLATE,
  id: "t1",
  hasEdition: true,
  work: [
    { key: "maker", label: "厂商", kind: "text" },
    { key: "scale", label: "比例", kind: "select", options: [{ value: "1-7", label: "1/7" }] },
    { key: "lines", label: "系列", kind: "multiselect", options: [{ value: "a", label: "A" }] },
  ],
};

describe("两个标题是不是同一个", () => {
  it("只差大小写、标点、空白的一样；空标题不算", () => {
    expect(titleMatches("book", "2001：太空漫游", "2001 太空漫游")).toBe(true);
    expect(titleMatches("music", "Hopes And Fears", "hopes and  fears")).toBe(true);
    expect(titleMatches("book", "", "")).toBe(false);
    expect(titleMatches(undefined, "叶惠美", "葉惠美")).toBe(false);
  });

  it("游戏的罗马数字和阿拉伯数字算一样，单个字母的不算；书和唱片的不这么比", () => {
    expect(titleMatches("game", "Final Fantasy VII", "Final Fantasy 7")).toBe(true);
    expect(titleMatches("game", "Mega Man X", "Mega Man 10")).toBe(false);
    expect(titleMatches("book", "Final Fantasy VII", "Final Fantasy 7")).toBe(false);
  });
});

describe("两个条目是不是同一样东西", () => {
  it("书：标题和作者都一样，作者是同一个人就行，写法可以不一样；没有作者的不并，标题不一样的也不并", () => {
    const mine = thing("无人生还", { author: "[英] 阿加莎·克里斯蒂" });
    expect(sameThing(BUILT_IN.book, mine, thing("无人生还", { author: "阿加莎·克里斯蒂" }))).toBe(true);
    expect(sameThing(BUILT_IN.book, mine, thing("无人生还", { author: "阿加莎·克里斯蒂", originalLanguage: "英文" }))).toBe(true);
    expect(sameThing(BUILT_IN.book, mine, thing("无人生还", { author: "阿加莎·克里斯蒂" }))).toBe(true);
    // 一边只有英文名，另一边英文名和中文名都写了
    expect(
      sameThing(BUILT_IN.book, thing("最好的告别", { author: "Atul Gawande" }), thing("最好的告别", { author: "[美] 阿图·葛文德（Atul Gawande）" })),
    ).toBe(true);
    // 没有作者的不敢并，有一边没有也一样
    expect(sameThing(BUILT_IN.book, thing("论语"), thing("论语"))).toBe(false);
    expect(sameThing(BUILT_IN.book, mine, thing("无人生还"))).toBe(false);
    expect(sameThing(BUILT_IN.book, mine, thing("无人生还", { author: "别人" }))).toBe(false);
    expect(sameThing(BUILT_IN.book, mine, thing("东方快车谋杀案", { author: "阿加莎·克里斯蒂" }))).toBe(false);
  });

  it("唱片：标题和表演者都一样，专辑类型都写了的要一样；没有表演者的不并", () => {
    const mine = thing("范特西", { artist: "周杰伦", albumType: "album" });
    expect(sameThing(BUILT_IN.music, mine, thing("范特西", { artist: "周杰倫" }))).toBe(false);
    expect(sameThing(BUILT_IN.music, mine, thing("范特西", { artist: "周杰伦" }))).toBe(true);
    expect(sameThing(BUILT_IN.music, mine, thing("范特西", { artist: "周杰伦", albumType: "ep" }))).toBe(false);
    expect(sameThing(BUILT_IN.music, mine, thing("范特西", { artist: "周杰伦", albumType: "album", genre: "流行" }))).toBe(true);
    // 表演者的写法可以不一样：后面多带了中文名、乐团名的
    expect(sameThing(BUILT_IN.music, thing("Fearless", { artist: "Taylor Swift" }), thing("Fearless", { artist: "Taylor Swift 泰勒·斯威夫特" }))).toBe(true);
    expect(sameThing(BUILT_IN.music, thing("迷雾森林", { artist: "班得瑞" }), thing("迷雾森林", { artist: "班得瑞乐团" }))).toBe(true);
    // 合辑、原声带常常没有表演者：标题一样也不并
    expect(sameThing(BUILT_IN.music, thing("La La Land"), thing("La La Land"))).toBe(false);
  });

  it("游戏：标题一样就是同一个", () => {
    expect(sameThing(BUILT_IN.game, thing("Hades", { developer: "Supergiant" }), thing("hades", { developer: "别人" }))).toBe(true);
    expect(sameThing(BUILT_IN.game, thing("Hades II"), thing("Hades III"))).toBe(false);
  });

  it("自建的模板：基本信息里写了的每一项都要一样，两边都没写的算一样", () => {
    const mine = thing("路飞", { maker: "万代", scale: "1-7", lines: ["a"] });
    expect(sameThing(figure, mine, thing("路飞", { maker: "万代", scale: "1-7", lines: ["a"] }))).toBe(true);
    // 多选的不看先后，文字只差写法的算一样
    expect(sameThing(figure, thing("路飞", { lines: ["a", "b"] }), thing("路飞 ", { lines: ["b", "a"] }))).toBe(true);
    expect(sameThing(figure, thing("路飞", { maker: "万代" }), thing("路飞", { maker: " 万代 " }))).toBe(true);
    // 有一项不一样就是两个
    expect(sameThing(figure, mine, thing("路飞", { maker: "万代", scale: "1-4", lines: ["a"] }))).toBe(false);
    expect(sameThing(figure, mine, thing("路飞", { maker: "Medicos", scale: "1-7", lines: ["a"] }))).toBe(false);
    // 一边写了一边没写：没法比，不当成同一个
    expect(sameThing(figure, mine, thing("路飞", { maker: "万代", scale: "1-7" }))).toBe(false);
    expect(sameThing(figure, thing("路飞"), thing("路飞"))).toBe(true);
  });
});

describe("归到已有的作品下", () => {
  it("基本信息以已有的为准，只把原来空着的补上", () => {
    expect(
      fillBlanks(BUILT_IN.book, { author: "刘慈欣", originalLanguage: "" }, { author: "别人", originalLanguage: "中文" }),
    ).toEqual({ author: "刘慈欣", originalLanguage: "中文" });
    // 都填了的照旧
    expect(fillBlanks(BUILT_IN.book, { author: "刘慈欣" }, { author: "刘慈欣" })).toEqual({ author: "刘慈欣" });
  });

  it("两份版本资料是不是一模一样：键的先后、没填的不算", () => {
    expect(sameAttributes({ format: "physical", isbn: "9787536692930" }, { isbn: "9787536692930", format: "physical" })).toBe(true);
    expect(sameAttributes({ format: "physical", binding: undefined }, { format: "physical" })).toBe(true);
    expect(sameAttributes({ format: "physical" }, { format: "digital" })).toBe(false);
    expect(sameAttributes({ format: "physical", platform: ["switch"] }, { format: "physical", platform: ["switch", "ps5"] })).toBe(false);
  });

  it("标题拆成一段一段：去掉标点、空白，太短的不要", () => {
    expect(titleChunks("2001：太空漫游")).toEqual(["2001", "太空漫游"]);
    expect(titleChunks("The Legend of Zelda: Breath of the Wild")).toEqual([
      "The",
      "Legend",
      "Zelda",
      "Breath",
      "the",
      "Wild",
    ]);
    expect(titleChunks("三体")).toEqual([]);
    expect(titleChunks("FF7")).toEqual(["FF7"]);
  });

  it("按标题里的一段找已有的时，罗马数字连阿拉伯数字的写法一起找", () => {
    expect(chunkSpellings("VII")).toEqual(["VII", "7"]);
    expect(chunkSpellings("viii")).toEqual(["viii", "8"]);
    expect(chunkSpellings("Zelda")).toEqual(["Zelda"]);
  });
});
