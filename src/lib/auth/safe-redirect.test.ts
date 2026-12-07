import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-redirect.ts";

describe("登录后跳回去的地址", () => {
  it("站内的路径原样回去，带着查询参数也行", () => {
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
