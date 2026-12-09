import { describe, expect, it } from "vitest";
import { EMAIL_MAX, isEmail, normalizeEmail, passwordProblem } from "./model.ts";

describe("邮箱的收拾", () => {
  it("去掉首尾的空白，转成小写：邮箱不分大小写", () => {
    expect(normalizeEmail("  Zhang.San@Example.COM\n")).toBe("zhang.san@example.com");
  });

  it("看着像一个邮箱的才收", () => {
    expect(isEmail("a@b.co")).toBe(true);
    expect(isEmail("张三@例子.中国")).toBe(true);

    const bad = ["", "a@b", "a b@c.co", "a@b@c.co", "@c.co", "a@", "a@.co", "c.co"];
    for (const value of bad) expect(isEmail(value), value).toBe(false);
  });

  it("太长的不收", () => {
    const local = "a".repeat(EMAIL_MAX);
    expect(isEmail(`${local}@b.co`)).toBe(false);
    expect(isEmail(`${local.slice(0, 245)}@b.co`)).toBe(true);
  });
});

describe("密码的规矩", () => {
  const email = "zhang.san@example.com";

  it("至少八位，至多一百二十八位，话里带着数", () => {
    expect(passwordProblem("1234567", email)).toBe("密码至少 8 位");
    expect(passwordProblem("", email)).toBe("密码至少 8 位");
    expect(passwordProblem("a".repeat(129), email)).toBe("密码最多 128 位");
    expect(passwordProblem("a".repeat(128), email)).toBeNull();
  });

  it("不强制大小写、数字和符号", () => {
    expect(passwordProblem("aaaaaaaa", email)).toBeNull();
    expect(passwordProblem("陈列日记真好看啊", email)).toBeNull();
  });

  it("不能和邮箱一样，也不能就是 @ 前面那一段", () => {
    const email = "zhangsan@example.com";
    expect(passwordProblem("zhangsan@example.com", email)).toBe("密码不能和邮箱一样");
    expect(passwordProblem("ZhangSan@Example.com", email)).toBe("密码不能和邮箱一样");
    expect(passwordProblem("zhangsan", email)).toBe("密码不能和邮箱一样");
    // @ 后面那一段不是“一样”
    expect(passwordProblem("example.com", email)).toBeNull();
  });

  it("没给邮箱时只看别的规矩", () => {
    expect(passwordProblem("zhangsan", "")).toBeNull();
  });

  it("最常见的那几个不收，不分大小写", () => {
    expect(passwordProblem("password", email)).toBe("这个密码太常见了，换一个");
    expect(passwordProblem("Password1", email)).toBe("这个密码太常见了，换一个");
    expect(passwordProblem("password-like-phrase", email)).toBeNull();
  });
});
