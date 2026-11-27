import { describe, expect, it } from "vitest";
import { insertAt } from "./order";

describe("把藏品放进列表的某个位置", () => {
  it("放到开头、中间、末尾", () => {
    expect(insertAt(["b", "c"], "a", 0)).toEqual(["a", "b", "c"]);
    expect(insertAt(["a", "c"], "b", 1)).toEqual(["a", "b", "c"]);
    expect(insertAt(["a", "b"], "c", 2)).toEqual(["a", "b", "c"]);
  });

  it("超出范围时放到最前或者最后", () => {
    expect(insertAt(["a", "b"], "c", -5)).toEqual(["c", "a", "b"]);
    expect(insertAt(["a", "b"], "c", 99)).toEqual(["a", "b", "c"]);
  });

  it("位置不是有效数字时放到最后", () => {
    expect(insertAt(["a", "b"], "c", Number.NaN)).toEqual(["a", "b", "c"]);
    expect(insertAt(["a", "b"], "c", Number.POSITIVE_INFINITY)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("藏品已经在列表里时是调整顺序，不会出现两份", () => {
    expect(insertAt(["a", "b", "c", "d"], "a", 2)).toEqual(["b", "c", "a", "d"]);
    expect(insertAt(["a", "b", "c", "d"], "d", 0)).toEqual(["d", "a", "b", "c"]);
    expect(insertAt(["a", "b", "c"], "b", 1)).toEqual(["a", "b", "c"]);
    expect(insertAt(["a", "b", "c"], "c", 99)).toEqual(["a", "b", "c"]);
  });

  it("空列表和小数的位置", () => {
    expect(insertAt<string>([], "a", 0)).toEqual(["a"]);
    expect(insertAt(["a", "b"], "c", 1.7)).toEqual(["a", "c", "b"]);
  });

  it("不改动传进来的列表", () => {
    const list = ["a", "b"];
    insertAt(list, "c", 0);
    expect(list).toEqual(["a", "b"]);
  });
});
