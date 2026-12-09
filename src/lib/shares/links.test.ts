import { describe, expect, it } from "vitest";
import { newToken } from "../auth/token.ts";
import { SHARE_PREFIX, isShareToken, sharePath } from "./links.ts";

describe("分享链接的令牌和网址", () => {
  it("newToken 给出来的令牌都认得", () => {
    for (let round = 0; round < 50; round += 1) expect(isShareToken(newToken())).toBe(true);
  });

  it("不是那个样子的不认：长短不对、带着别的字符、空的", () => {
    const token = newToken();
    expect(isShareToken(token.slice(1))).toBe(false);
    expect(isShareToken(`${token}a`)).toBe(false);
    expect(isShareToken(`${token.slice(1)}/`)).toBe(false);
    expect(isShareToken(`${token.slice(1)}+`)).toBe(false);
    expect(isShareToken("")).toBe(false);
  });

  it("公开页在 /s/ 下面，后面跟着令牌", () => {
    expect(SHARE_PREFIX).toBe("/s/");
    expect(sharePath("abc")).toBe("/s/abc");
  });
});
