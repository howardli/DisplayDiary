import { describe, expect, it } from "vitest";
import {
  chunkSpellings,
  fillBlanks,
  sameAttributes,
  sameRelease,
  sameThing,
  titleChunks,
  titleMatches,
} from "./same-thing.ts";
import { BUILT_IN, FREE_TEMPLATE } from "../templates/built-in.ts";
import type { TemplateDef } from "../templates/definition.ts";
import { composeTemplate, type OwnField } from "../templates/fields.ts";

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

  it("说了罗马数字算一样的模板（游戏）才这么比，单个字母的不算；没说的（书、唱片、自己建的）不这么比", () => {
    expect(titleMatches("game", "Final Fantasy VII", "Final Fantasy 7")).toBe(true);
    expect(titleMatches("game", "Mega Man X", "Mega Man 10")).toBe(false);
    expect(titleMatches("book", "Final Fantasy VII", "Final Fantasy 7")).toBe(false);
    expect(titleMatches("t1", "Final Fantasy VII", "Final Fantasy 7")).toBe(false);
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

  it("自己建的类别勾了署名：和书一个规矩，名字和署名（同一个人）都对上才算同一样东西，别的基本信息不比", () => {
    const own = (byline: boolean): TemplateDef =>
      composeTemplate({
        id: "t-film",
        label: "电影",
        hasFormat: false,
        fields: [
          { key: "f_year", layer: "work", label: "年份", kind: "number", required: false, options: [] } satisfies OwnField,
          {
            key: "f_director",
            layer: "work",
            label: "导演",
            kind: "text",
            required: false,
            options: [],
            ...(byline ? { byline: true } : {}),
          } satisfies OwnField,
        ],
        suggestedTags: [],
      });
    const mine = thing("盗梦空间", { f_director: "Christopher Nolan", f_year: 2010 });
    const theirs = thing("盗梦空间", { f_director: "克里斯托弗·诺兰（Christopher Nolan）" });
    // 没勾署名：年份一边写了一边没写，不当成同一个
    expect(sameThing(own(false), mine, theirs)).toBe(false);
    // 勾了署名：导演是同一个人就是同一部，年份不比
    expect(sameThing(own(true), mine, theirs)).toBe(true);
    expect(sameThing(own(true), mine, thing("盗梦空间", { f_director: "别人", f_year: 2010 }))).toBe(false);
    // 没写导演的不敢并
    expect(sameThing(own(true), thing("盗梦空间"), thing("盗梦空间"))).toBe(false);
  });

  // 规矩不是写给书、唱片、游戏的，是写在模板的定义里的：随便一个模板照着说，就照着比
  it("模板的定义里说了怎么比的（见 TemplateDef 的 identity），只比说的那几项", () => {
    const film: TemplateDef = {
      ...FREE_TEMPLATE,
      id: "t-film",
      hasEdition: true,
      work: [
        { key: "director", label: "导演", kind: "text" },
        { key: "year", label: "年份", kind: "number" },
        { key: "country", label: "国家", kind: "text" },
      ],
      identity: { makers: ["director"], traits: ["year"], numerals: true },
    };
    // 说了罗马数字算一样
    expect(sameThing(film, thing("Star Wars VI", { director: "George Lucas" }), thing("Star Wars 6", { director: "George Lucas" }))).toBe(true);
    // “谁做的”得是同一个人
    expect(sameThing(film, thing("Star Wars", { director: "George Lucas" }), thing("Star Wars", { director: "Irvin Kershner" }))).toBe(false);
    // 还要比的那一项：两边都写了就必须一样，有一边没写的不比
    expect(sameThing(film, thing("Star Wars", { director: "George Lucas", year: 1977 }), thing("Star Wars", { director: "George Lucas", year: 1977 }))).toBe(true);
    expect(sameThing(film, thing("Star Wars", { director: "George Lucas", year: 1977 }), thing("Star Wars", { director: "George Lucas", year: 1981 }))).toBe(false);
    expect(sameThing(film, thing("Star Wars", { director: "George Lucas", year: 1977 }), thing("Star Wars", { director: "George Lucas" }))).toBe(true);
    // 没点名要比的不比（按“每一项都要一样”的规矩，下面对不上，也不算）
    expect(sameThing(film, thing("Star Wars", { director: "George Lucas", country: "美国" }), thing("Star Wars", { director: "George Lucas" }))).toBe(true);
  });

  it("手填的名字对得上它别的叫法（中文名、别名）也算对得上：手填的是中文的游戏名，目录里的作品记的是英文原名", () => {
    const gta = { title: "Grand Theft Auto V", attributes: {}, names: ["侠盗猎车手5", "GTA5"] };
    expect(sameThing(BUILT_IN.game, thing("侠盗猎车手5"), gta)).toBe(true);
    // 只差写法的规矩同标题：不分大小写
    expect(sameThing(BUILT_IN.game, thing("gta5"), gta)).toBe(true);
    // 长得像不算，没有别的叫法时也只比标题
    expect(sameThing(BUILT_IN.game, thing("侠盗猎车手"), gta)).toBe(false);
    expect(sameThing(BUILT_IN.game, thing("侠盗猎车手5"), thing("Grand Theft Auto V"))).toBe(false);
    // 别的条件照旧：唱片还要表演者对得上
    const album = { title: "Fantasy", attributes: { artist: "周杰伦" }, names: ["范特西"] };
    expect(sameThing(BUILT_IN.music, thing("范特西", { artist: "周杰伦" }), album)).toBe(true);
    expect(sameThing(BUILT_IN.music, thing("范特西", { artist: "别人" }), album)).toBe(false);
  });
});

describe("自己填的版本是不是目录里的这一个", () => {
  it("条码一样就算：书的 ISBN、唱片和游戏的条码，分隔符和大小写不算", () => {
    expect(sameRelease({ isbn: "978-7-111-11111-1" }, { isbn: "9787111111111", publisher: "机械工业" })).toBe(true);
    expect(sameRelease({ barcode: "4988001234564" }, { barcode: "4988001234564" })).toBe(true);
    expect(sameRelease({ isbn: "9787111111112" }, { isbn: "9787111111111" })).toBe(false);
  });

  it("自己填了的每一项目录的版本上都有、而且一样也算；目录里多出来的不算数", () => {
    const catalog = { format: "physical", platform: ["ps5"], publisher: "测试发行商", releaseDate: "2013" };
    expect(sameRelease({ format: "physical", platform: ["ps5"] }, catalog)).toBe(true);
    // 平台的先后不算
    expect(sameRelease({ format: "physical", platform: ["ps5", "switch"] }, { ...catalog, platform: ["switch", "ps5"] })).toBe(true);
    // 自己多填了一项目录上没有的，不算
    expect(sameRelease({ format: "physical", platform: ["ps5"], region: "hk" }, catalog)).toBe(false);
  });

  it("形态不一样的不算；自己选了形态、目录的没带，也不算，那是“目录的版本加上自己选的形态”", () => {
    expect(sameRelease({ format: "digital", platform: ["ps5"] }, { format: "physical", platform: ["ps5"] })).toBe(false);
    expect(sameRelease({ format: "digital", platform: ["windows"] }, { platform: ["windows"], publisher: "Valve" })).toBe(false);
    // 目录的带着形态、自己没选，算对得上
    expect(sameRelease({ platform: ["ps5"] }, { format: "physical", platform: ["ps5"] })).toBe(true);
  });
});

describe("并到已有的作品下时用的几样", () => {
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
