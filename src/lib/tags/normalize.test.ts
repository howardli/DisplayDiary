import { describe, expect, it } from "vitest";
import { cleanTagName, MAX_TAGS, normalizeTagNames } from "./normalize.ts";
import { suggestionsFor } from "./suggestions.ts";
import { BUILT_IN, FREE_TEMPLATE } from "../templates/built-in.ts";

describe("标签的名字", () => {
  it("去掉开头的 # 和首尾空白，中间的空白合成一个", () => {
    expect(cleanTagName("  已读 ")).toBe("已读");
    expect(cleanTagName("##想读")).toBe("想读");
    expect(cleanTagName("很   喜欢\t的东西")).toBe("很 喜欢 的东西");
  });

  it("太长的截短", () => {
    expect(cleanTagName("长".repeat(50))).toHaveLength(30);
  });
});

describe("一组标签", () => {
  it("空的不算，重复的只留第一个，不分大小写", () => {
    expect(normalizeTagNames(["已读", " ", "#已读", "在读", "在读 "])).toEqual([
      "已读",
      "在读",
    ]);
    expect(normalizeTagNames(["Wanted", "wanted", "WANTED"])).toEqual(["Wanted"]);
  });

  it("最多留这么多", () => {
    const many = Array.from({ length: 40 }, (_, index) => `标签${index}`);
    expect(normalizeTagNames(many)).toHaveLength(MAX_TAGS);
    expect(normalizeTagNames(many, 3)).toEqual(["标签0", "标签1", "标签2"]);
  });
});

describe("常用的标签", () => {
  it("先给模板上写的常用几个，再给空间里用得多的，重复的不重复列", () => {
    expect(suggestionsFor(BUILT_IN.book.suggestedTags, ["已读", "最爱", "签名版"])).toEqual([
      "想读",
      "在读",
      "已读",
      "最爱",
      "签名版",
    ]);
  });

  it("自由添加没有常用的，只用空间里用得多的", () => {
    expect(suggestionsFor(FREE_TEMPLATE.suggestedTags, ["最爱", "客厅"])).toEqual(["最爱", "客厅"]);
    expect(suggestionsFor([], [])).toEqual([]);
  });

  it("最多给 8 个", () => {
    const used = Array.from({ length: 20 }, (_, index) => `标签${index}`);
    expect(suggestionsFor(BUILT_IN.game.suggestedTags, used)).toHaveLength(8);
  });
});
