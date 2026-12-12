import { describe, expect, it } from "vitest";
import { suggestionsFor } from "./suggestions.ts";

describe("打标签时的建议", () => {
  it("模板上写的常用几个在前，空间里用得多的跟在后面，重复的（不分大小写）只留一个", () => {
    expect(suggestionsFor(["全新", "已拆", "PS5"], ["已拆", "ps5", " wishlist "])).toEqual([
      "全新",
      "已拆",
      "PS5",
      " wishlist ",
    ]);
  });

  it("最多给几个：默认 8 个", () => {
    const many = Array.from({ length: 12 }, (_, index) => `标签${index}`);
    expect(suggestionsFor(many.slice(0, 4), many.slice(2))).toHaveLength(8);
    expect(suggestionsFor([], many, 3)).toEqual(["标签0", "标签1", "标签2"]);
    expect(suggestionsFor([], [])).toEqual([]);
  });
});
