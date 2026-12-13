import { describe, expect, it } from "vitest";
import {
  ACCENT_FROM,
  ACCENT_TO,
  compactSearchText,
  foldSearchText,
  matchesSearchText,
  parseSearchQuery,
} from "./search.ts";

describe("搜索词规范化与纯文本匹配", () => {
  it("变音折叠表一一对应，且不破坏日文假名浊点", () => {
    expect([...ACCENT_FROM].length).toBe([...ACCENT_TO].length);
    expect(foldSearchText("Pokémon Ragnarök Ōkami")).toBe("pokemon ragnarok okami");
    expect(foldSearchText("ゼルダの伝説 がぱ")).toBe("ゼルダの伝説 がぱ");
    expect(foldSearchText("Baldur's Gate & Assassin’s Creed")).toBe("baldurs gate & assassins creed");
  });

  it("多词与中英文标点分词：忽略空格和冒号也能命中", () => {
    const botw = "The Legend of Zelda: Breath of the Wild 塞尔达传说旷野之息 旷野之息 野炊";
    expect(matchesSearchText(botw, parseSearchQuery("塞尔达 旷野之息"))).toBe(true);
    expect(matchesSearchText(botw, parseSearchQuery("塞尔达传说：旷野之息"))).toBe(true);
    expect(matchesSearchText(botw, parseSearchQuery("zelda 旷野"))).toBe(true);
    expect(matchesSearchText(botw, parseSearchQuery("塞尔达 王国之泪"))).toBe(false);

    const wukong = "Black Myth: Wukong 黑神话悟空 黑悟空 黑猴";
    expect(matchesSearchText(wukong, parseSearchQuery("黑神话 悟空"))).toBe(true);
    expect(matchesSearchText(wukong, parseSearchQuery("黑神话：悟空"))).toBe(true);
  });

  it("紧凑无空格写法匹配带连字符或空格的标题，同时短词不跨词误中", () => {
    expect(matchesSearchText("Spider-Man 蜘蛛侠", parseSearchQuery("spiderman"))).toBe(true);
    expect(matchesSearchText("Spider-Man 蜘蛛侠", parseSearchQuery("spider man"))).toBe(true);
    expect(matchesSearchText("Half-Life 2 半条命2", parseSearchQuery("halflife2"))).toBe(true);
    expect(matchesSearchText("S.T.A.L.K.E.R. 2 潜行者2", parseSearchQuery("stalker 2"))).toBe(true);
    expect(matchesSearchText("Watch_Dogs 看门狗", parseSearchQuery("watch dogs"))).toBe(true);
    expect(matchesSearchText("Watch_Dogs 看门狗", parseSearchQuery("watchdogs"))).toBe(true);
    expect(matchesSearchText("Grand Theft Auto VI 侠盗猎车手6 GTA6", parseSearchQuery("gta 6"))).toBe(true);
    expect(matchesSearchText("Grand Theft Auto VI 侠盗猎车手6 GTA6", parseSearchQuery("gta6"))).toBe(true);

    // 2–3 字符短词不启用紧凑跨词匹配，避免 "t[o w]orld" 误中 "ow"
    expect(parseSearchQuery("ow").compactQuery).toBeNull();
    expect(parseSearchQuery("er").compactQuery).toBeNull();
    expect(matchesSearchText("To World", parseSearchQuery("ow"))).toBe(false);
    expect(matchesSearchText("Overwatch 守望先锋 OW", parseSearchQuery("ow"))).toBe(true);
  });

  it("罗马数字与阿拉伯数字互通，且不误中单词内部的字母 v/x", () => {
    expect(matchesSearchText("Final Fantasy VII", parseSearchQuery("final fantasy 7"))).toBe(true);
    expect(matchesSearchText("Grand Theft Auto VI", parseSearchQuery("grand theft auto 6"))).toBe(true);
    expect(matchesSearchText("Baldur's Gate III", parseSearchQuery("baldurs gate 3"))).toBe(true);
    expect(matchesSearchText("The Witcher III: Wild Hunt", parseSearchQuery("witcher 3"))).toBe(true);
    expect(matchesSearchText("最终幻想7 FF7", parseSearchQuery("final fantasy vii"))).toBe(false);
    expect(matchesSearchText("Final Fantasy 7 最终幻想7", parseSearchQuery("final fantasy vii"))).toBe(true);

    // "5" 对应的罗马数字 "v" 只按整词匹配，不能误中 "Devil" 或 "Overwatch"
    expect(matchesSearchText("Devil May Cry", parseSearchQuery("devil 5"))).toBe(false);
    expect(matchesSearchText("Grand Theft Auto V", parseSearchQuery("grand theft auto 5"))).toBe(true);

    // 排位用的精确键同时包含阿拉伯数字与罗马数字变体
    expect(parseSearchQuery("final fantasy 7").exactKeys).toEqual(["finalfantasy7", "finalfantasyvii"]);
    expect(parseSearchQuery("gta 6").exactKeys).toEqual(["gta6", "gtavi"]);
  });

  it("带连字符的 ISBN 保留数字间连字符，不误中书名里不带连字符的数字串", () => {
    const parsed = parseSearchQuery("978-12-3456-789-0");
    expect(parsed.compactQuery).toBeNull();
    expect(parsed.tokens.map((t) => t.text)).toEqual(["978-12-3456-789-0"]);
    expect(matchesSearchText("读书笔记 9781234567890", parsed)).toBe(false);
    expect(matchesSearchText("书号 978-12-3456-789-0", parsed)).toBe(true);
  });

  it("空白、纯标点与紧凑文本边界处理", () => {
    expect(parseSearchQuery("   ").tokens).toEqual([]);
    expect(matchesSearchText("任意标题", parseSearchQuery("   "))).toBe(false);
    expect(compactSearchText("塞尔达传说：旷野之息")).toBe("塞尔达传说旷野之息");
    expect(parseSearchQuery("!!!").tokens).toEqual([{ text: "!!!" }]);
  });
});
