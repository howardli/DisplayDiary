import { describe, expect, it } from "vitest";
import { fail } from "./result.ts";

describe("fail", () => {
  it("返回带原因的失败结果", () => {
    expect(fail("名字太长")).toEqual({ ok: false, error: "名字太长" });
  });
});
