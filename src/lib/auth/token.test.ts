import { describe, expect, it } from "vitest";
import { hashToken, inviteMatches, newToken } from "./token.ts";

describe("令牌", () => {
  it("是 43 个字符的随机串，每次都不一样，能直接放进网址", () => {
    const tokens = new Set(Array.from({ length: 20 }, newToken));
    expect(tokens.size).toBe(20);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("库里存的是哈希：同一个令牌哈希一样，不同的令牌哈希不一样，从哈希里看不出令牌", () => {
    const token = newToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
    expect(hashToken(newToken())).not.toBe(hashToken(token));
  });
});

describe("邀请码", () => {
  it("没设邀请码时填什么都行", () => {
    expect(inviteMatches(undefined, "")).toBe(true);
    expect(inviteMatches(undefined, "随便填的")).toBe(true);
  });

  it("设了就要一模一样，大小写、首尾的空白都算不一样", () => {
    expect(inviteMatches("quiet-pine-42", "quiet-pine-42")).toBe(true);
    expect(inviteMatches("quiet-pine-42", "")).toBe(false);
    expect(inviteMatches("quiet-pine-42", "quiet-pine-43")).toBe(false);
    expect(inviteMatches("quiet-pine-42", "Quiet-pine-42")).toBe(false);
    expect(inviteMatches("quiet-pine-42", "quiet-pine-42 ")).toBe(false);
  });
});
