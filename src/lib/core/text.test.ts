import { describe, expect, it } from "vitest";
import { cleanName, isUuid, squash, toNumber } from "./text.ts";

describe("squash", () => {
  it("把换行和缩进合成一个空格，去掉首尾的空白", () => {
    expect(squash("  三体\n    刘慈欣\n  ")).toBe("三体 刘慈欣");
  });

  it("空着的时候是空串", () => {
    expect(squash(" \n\t ")).toBe("");
  });
});

describe("cleanName", () => {
  it("收拾过之后拿它当名字：去掉首尾的空白，中间连续的空白合成一个", () => {
    expect(cleanName("  常听的\n 唱片 ", 10)).toBe("常听的 唱片");
  });

  it("收拾完什么都不剩，或者超过了上限，就不合格", () => {
    expect(cleanName(" \n ", 10)).toBeNull();
    expect(cleanName("一二三四五", 4)).toBeNull();
  });

  it("正好到上限的算合格", () => {
    expect(cleanName("一二三四五", 5)).toBe("一二三四五");
  });
});

describe("toNumber", () => {
  it("读出页面上的数字，前后和中间的空白不影响", () => {
    expect(toNumber(" 9.2 ")).toBe(9.2);
    expect(toNumber("\n12345\n")).toBe(12345);
  });

  it("空着或者没给时是 null，不是 0", () => {
    expect(toNumber("")).toBeNull();
    expect(toNumber("  \n")).toBeNull();
    expect(toNumber(undefined)).toBeNull();
    expect(toNumber(null)).toBeNull();
  });

  it("不是数字时是 null", () => {
    expect(toNumber("很少人评价")).toBeNull();
    expect(toNumber("1 234")).toBeNull();
  });
});

describe("isUuid", () => {
  it("只认标准 8-4-4-4-12 十六进制 UUID", () => {
    expect(isUuid("0f1e2d3c-4b5a-4968-8777-66554433aabb")).toBe(true);
    expect(isUuid("0F1E2D3C-4B5A-4968-8777-66554433AABB")).toBe(true);
    expect(isUuid("-".repeat(36))).toBe(false);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid("")).toBe(false);
  });
});
