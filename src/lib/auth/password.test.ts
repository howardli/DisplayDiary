import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password.ts";

describe("登录密码的哈希和校验", () => {
  // 只是测试用的数据，和任何真实的密码无关
  const password = "sample-password-7Qxk";

  it("正确的密码能通过，错误的密码通不过", async () => {
    const hash = await hashPassword(password);
    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword("sample-password-7Qxj", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("每次生成的哈希都不一样，因为盐是随机的", async () => {
    const [a, b] = await Promise.all([hashPassword("同一个密码"), hashPassword("同一个密码")]);
    expect(a).not.toBe(b);
    expect(await verifyPassword("同一个密码", a)).toBe(true);
    expect(await verifyPassword("同一个密码", b)).toBe(true);
  });

  it("哈希被改动一个字符就通不过", async () => {
    const hash = await hashPassword("密码");
    const last = hash.slice(-1);
    const tampered = hash.slice(0, -1) + (last === "0" ? "1" : "0");
    expect(await verifyPassword("密码", tampered)).toBe(false);
  });

  it("哈希缺失或格式不对时一律不通过，也不会抛错", async () => {
    const bad = [
      undefined,
      "",
      "abc",
      "scrypt",
      "scrypt:a:b:c:d:e",
      "md5:1:2:3:4:5",
      // 盐和哈希里有不是十六进制的字符
      "scrypt:16384:8:1:zz:00",
      "scrypt:16384:8:1:00:zz",
      // 少了最后一段
      "scrypt:16384:8:1:00ff",
    ];
    for (const stored of bad) {
      expect(await verifyPassword("密码", stored), String(stored)).toBe(false);
    }
  });

  it("哈希里不含 $，放进 .env 不会被当成变量展开", async () => {
    const hash = await hashPassword("密码");
    expect(hash).not.toContain("$");
    expect(hash).toMatch(/^scrypt:16384:8:1:[0-9a-f]{32}:[0-9a-f]{128}$/);
  });

  it("中文和表情符号的密码也能正确校验", async () => {
    const password = "陈列日记📚";
    const hash = await hashPassword(password);
    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword("陈列日记", hash)).toBe(false);
  });
});
