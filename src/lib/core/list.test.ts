import { describe, expect, it } from "vitest";
import { moveItem, moveMatching } from "./list.ts";

describe("moveItem", () => {
  it("把指定位置往前或往后挪一位，不改原数组", () => {
    const source = ["a", "b", "c"];
    expect(moveItem(source, 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(source, 1, 1)).toEqual(["a", "c", "b"]);
    expect(source).toEqual(["a", "b", "c"]);
  });

  it("已经在头尾或越界时原样返回副本", () => {
    expect(moveItem(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b"], 1, 1)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b"], -1, 1)).toEqual(["a", "b"]);
  });
});

describe("moveMatching", () => {
  it("按条件找到那一项并挪动", () => {
    const list = [{ id: "1" }, { id: "2" }, { id: "3" }];
    expect(moveMatching(list, (item) => item.id === "2", 1)).toEqual([
      { id: "1" },
      { id: "3" },
      { id: "2" },
    ]);
    expect(moveMatching(list, (item) => item.id === "9", 1)).toEqual(list);
  });
});
