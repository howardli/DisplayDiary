import { describe, expect, it } from "vitest";
import { blockedMessage, looksBlocked } from "./block.ts";

describe("豆瓣反爬拦截识别", () => {
  it("正常 200 条目页不算被拦", () => {
    expect(looksBlocked(200, "https://book.douban.com/subject/2567698/", "<html><title>三体</title></html>")).toBe(
      false,
    );
  });

  it("非 2xx 状态码、跳转到登录或验证页、页面含异常提示都判为被拦", () => {
    expect(looksBlocked(403, "https://book.douban.com/subject/1/", "")).toBe(true);
    expect(looksBlocked(418, "https://book.douban.com/subject/1/", "")).toBe(true);
    expect(looksBlocked(200, "https://sec.douban.com/a?r=1", "<html></html>")).toBe(true);
    expect(looksBlocked(200, "https://accounts.douban.com/passport/login", "<html></html>")).toBe(true);
    expect(looksBlocked(200, "https://book.douban.com/misc/sorry", "<html></html>")).toBe(true);
    expect(looksBlocked(200, "https://book.douban.com/subject/1/", "检测到有异常请求")).toBe(true);
    expect(looksBlocked(200, "https://book.douban.com/subject/1/", "请输入验证码继续")).toBe(true);
  });

  it("提示语包含状态码和最终地址", () => {
    const msg = blockedMessage(403, "https://sec.douban.com/a");
    expect(msg).toContain("403");
    expect(msg).toContain("https://sec.douban.com/a");
  });
});
