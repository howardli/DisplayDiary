import { afterEach, describe, expect, it, vi } from "vitest";
import { appUrl, checkAppUrl } from "./site.ts";

describe("appUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("开发时没配 APP_URL 用本机 3000 端口", () => {
    vi.stubEnv("APP_URL", "");
    delete process.env.APP_URL;
    vi.stubEnv("NODE_ENV", "development");
    expect(appUrl("/login")).toBe("http://localhost:3000/login");
  });

  it("配了 APP_URL 时去掉末尾多余的斜杠", () => {
    vi.stubEnv("APP_URL", "https://example.com///");
    expect(appUrl("/s/abc")).toBe("https://example.com/s/abc");
  });

  it("生产环境没配 APP_URL 时报错", () => {
    vi.stubEnv("APP_URL", "");
    delete process.env.APP_URL;
    vi.stubEnv("NODE_ENV", "production");
    expect(() => checkAppUrl()).toThrow("APP_URL");
  });
});
