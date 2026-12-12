import { describe, expect, it } from "vitest";
import { openBrackets, sortGenre, splitLine } from "./music-genre.ts";

describe("豆瓣音乐榜单行切分与流派归类", () => {
  it("splitLine 只按带空格的斜杠切分，保留括号内与紧凑斜杠（如 AC/DC）", () => {
    expect(splitLine("AC/DC / 1980 / 专辑 / CD / 摇滚")).toEqual([
      "AC/DC",
      "1980",
      "专辑",
      "CD",
      "摇滚",
    ]);
    expect(splitLine("福祿壽（周俊偉 / 金木義則 / 范晓萱） / 2003 / 专辑")).toEqual([
      "福祿壽（周俊偉 / 金木義則 / 范晓萱）",
      "2003",
      "专辑",
    ]);
  });

  it("sortGenre 把末尾的介质/版本说明挪回 descriptors，真正流派保留", () => {
    expect(sortGenre(["专辑"], "CD")).toEqual({ descriptors: ["专辑", "CD"], genre: null });
    expect(sortGenre(["专辑"], "流行")).toEqual({ descriptors: ["专辑"], genre: "流行" });
    expect(sortGenre(["专辑"], "原声")).toEqual({ descriptors: ["专辑"], genre: "原声" });
    expect(sortGenre(["专辑"], null)).toEqual({ descriptors: ["专辑"], genre: null });
  });

  it("openBrackets 统计中英文括号未闭合层数", () => {
    expect(openBrackets("a (b (c))")).toBe(0);
    expect(openBrackets("a（b / c")).toBe(1);
  });
});
