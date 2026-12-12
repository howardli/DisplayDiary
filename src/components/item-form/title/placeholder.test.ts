import { describe, expect, it } from "vitest";
import { BUILT_IN, FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { TemplateDef } from "@/lib/templates/definition";
import { placeholderFor } from "./placeholder";

describe("标题框的占位提示", () => {
  it("自由添加和跨类别搜索各用各自的话", () => {
    expect(placeholderFor(FREE_TEMPLATE, false)).toBe("给它起个名字");
    expect(placeholderFor(undefined, true)).toBe("名字、作者、ISBN，或者贴一条豆瓣链接");
  });

  it("自带的三个模板按各自能搜的字段提示", () => {
    expect(placeholderFor(BUILT_IN.book, true)).toBe("书名、作者、ISBN，或贴豆瓣链接");
    expect(placeholderFor(BUILT_IN.music, true)).toBe("名字或艺术家，或贴豆瓣链接");
    expect(placeholderFor(BUILT_IN.game, true)).toBe("名字或开发商");
  });

  it("自己建的模板有作品层文本字段时带上第一个，没有时说清录过的可直接选", () => {
    const withText: TemplateDef = {
      ...FREE_TEMPLATE,
      id: "coin-1",
      label: "古钱币",
      hasEdition: true,
      work: [
        { key: "f_era", label: "朝代", kind: "select", options: [{ value: "清", label: "清" }] },
        { key: "f_note", label: "年号", kind: "text" },
      ],
    };
    expect(placeholderFor(withText, true)).toBe("名字或年号");

    const withoutText: TemplateDef = {
      ...withText,
      work: [{ key: "f_era", label: "朝代", kind: "select", options: [{ value: "清", label: "清" }] }],
    };
    expect(placeholderFor(withoutText, true)).toBe("名字，录过的可直接选");
  });
});
