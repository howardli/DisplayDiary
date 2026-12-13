import { describe, expect, it } from "vitest";
import { matchedBasic } from "./lookup-match.ts";
import { BUILT_IN } from "../templates/built-in.ts";

const BOOK = {
  title: "基地",
  chineseName: null,
  aliases: [] as string[],
  attributes: { author: "[美] 艾萨克·阿西莫夫", originalLanguage: "英文" },
};

describe("联想列表的一行是按基本信息里的哪一项找到的", () => {
  it("名字对不上、基本信息里的文字字段含有打的字：给出是哪一项", () => {
    expect(matchedBasic(BUILT_IN.book, BOOK, "阿西莫夫")).toBe("作者：[美] 艾萨克·阿西莫夫");
    expect(matchedBasic(BUILT_IN.book, BOOK, "英文")).toBe("原文语言：英文");
  });

  it("不分大小写；前后带着空格没关系", () => {
    const game = {
      title: "Super Mario World",
      chineseName: "超级马力欧世界",
      aliases: [],
      attributes: { developer: "Nintendo EAD", series: "Super Mario" },
    };
    expect(matchedBasic(BUILT_IN.game, game, "nintendo")).toBe("开发商：Nintendo EAD");
    expect(matchedBasic(BUILT_IN.game, game, "  super mario ")).toBeUndefined();
  });

  it("标题、中文名、别名对得上的不说明：看一眼就知道是按什么找到的", () => {
    expect(matchedBasic(BUILT_IN.book, BOOK, "基地")).toBeUndefined();
    const zelda = {
      title: "The Legend of Zelda: Breath of the Wild",
      chineseName: "塞尔达传说：旷野之息",
      aliases: ["BotW"],
      attributes: { developer: "Nintendo EPD" },
    };
    expect(matchedBasic(BUILT_IN.game, zelda, "塞尔达")).toBeUndefined();
    expect(matchedBasic(BUILT_IN.game, zelda, "botw")).toBeUndefined();
    // 多词、去掉冒号、罗马数字互通命中名字时，同样不显示“按基本信息找到”
    expect(matchedBasic(BUILT_IN.game, zelda, "塞尔达 旷野之息")).toBeUndefined();
    expect(matchedBasic(BUILT_IN.game, zelda, "塞尔达传说旷野之息")).toBeUndefined();
    // 名字对得上的时候，哪怕开发商里也有这段字也不说明
    expect(matchedBasic(BUILT_IN.game, zelda, "the")).toBeUndefined();
  });

  it("按基本信息找也支持多词与标点/重音折叠", () => {
    const game = {
      title: "Pokémon Scarlet",
      chineseName: "宝可梦朱",
      aliases: [],
      attributes: { developer: "Game Freak" },
    };
    expect(matchedBasic(BUILT_IN.game, game, "pokemon")).toBeUndefined();
    expect(matchedBasic(BUILT_IN.game, game, "gamefreak")).toBe("开发商：Game Freak");
    expect(matchedBasic(BUILT_IN.book, BOOK, "艾萨克 阿西莫夫")).toBe("作者：[美] 艾萨克·阿西莫夫");
  });

  it("只看文字字段：数字、下拉选项里对得上不算；哪一项都对不上、模板已经不在了、什么都没打，都是没有", () => {
    const music = {
      title: "范特西",
      chineseName: null,
      aliases: [] as string[],
      attributes: { artist: "周杰伦", albumType: "album", firstReleaseYear: 2001 },
    };
    expect(matchedBasic(BUILT_IN.music, music, "周杰伦")).toBe("艺术家：周杰伦");
    expect(matchedBasic(BUILT_IN.music, music, "album")).toBeUndefined();
    expect(matchedBasic(BUILT_IN.music, music, "2001")).toBeUndefined();
    expect(matchedBasic(BUILT_IN.book, BOOK, "刘慈欣")).toBeUndefined();
    expect(matchedBasic(undefined, { ...BOOK, attributes: { author: "刘慈欣" } }, "刘慈欣")).toBeUndefined();
    expect(matchedBasic(BUILT_IN.book, BOOK, "  ")).toBeUndefined();
  });
});
