import { describe, expect, it } from "vitest";
import { buildUrl, firstParam, isSitePath, safeNextPath } from "./url.ts";

describe("firstParam", () => {
  it("同名给了几个时取第一个", () => {
    expect(firstParam(["a", "b"])).toBe("a");
    expect(firstParam("a")).toBe("a");
    expect(firstParam(undefined)).toBeUndefined();
  });
});

describe("buildUrl", () => {
  it("空值和第一页不写进网址", () => {
    expect(buildUrl("/shelf", { q: "a b", page: 1, tag: "", sort: undefined })).toBe("/shelf?q=a+b");
    expect(buildUrl("/shelf", { page: 3 })).toBe("/shelf?page=3");
    expect(buildUrl("/shelf", { tag: ["x", "y"] })).toBe("/shelf?tag=x&tag=y");
    expect(buildUrl("/shelf", { q: null })).toBe("/shelf");
  });

  it("没有参数时不带问号，空路径回到首页", () => {
    expect(buildUrl("/shelf", {})).toBe("/shelf");
    expect(buildUrl("", {})).toBe("/");
  });
});

describe("站内路径校验", () => {
  it("站内的路径原样回去，带着查询参数也行", () => {
    expect(isSitePath("/items/abc?note=same-thing")).toBe(true);
    expect(safeNextPath("/items/abc?note=same-thing")).toBe("/items/abc?note=same-thing");
    expect(safeNextPath("/boxes/unassigned")).toBe("/boxes/unassigned");
  });

  it("别的网站的地址、以 // 开头的、不是字符串的，一律回首页", () => {
    expect(safeNextPath("https://evil.example/")).toBe("/");
    expect(safeNextPath("//evil.example/path")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath("items/abc")).toBe("/");
    expect(safeNextPath("")).toBe("/");
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath(["/a", "/b"])).toBe("/");
  });
});
