import { describe, expect, it } from "vitest";
import { COMPUTER_PLATFORMS, PLATFORMS, lookup } from "./platforms.ts";

describe("LaunchBox 平台映射", () => {
  it("常见主机、掌机和电脑平台映射到对应键值，未知平台原样返回", () => {
    expect(lookup(PLATFORMS, "Nintendo Switch")).toBe("switch");
    expect(lookup(PLATFORMS, "Sony Playstation 5")).toBe("ps5");
    expect(lookup(PLATFORMS, "Windows")).toBe("pc");
    expect(lookup(PLATFORMS, "Mystery Console")).toBe("Mystery Console");
    // 原型链上的键不能误命中
    expect(lookup(PLATFORMS, "toString")).toBe("toString");
  });

  it("电脑平台列表包含 Windows 和 Apple Mac OS", () => {
    expect(COMPUTER_PLATFORMS).toContain("Windows");
    expect(COMPUTER_PLATFORMS).toContain("Apple Mac OS");
  });
});
