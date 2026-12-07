import { describe, expect, it } from "vitest";
import { moveInDraft, moveOptionsOf, targetOf } from "./box-moves";

const others = [
  { id: "b", name: "书" },
  { id: "c", name: "唱片" },
];

describe("“移到…”里的选项", () => {
  it("手动排列的盒子有“本盒最前、本盒最后”，再加别的盒子", () => {
    expect(moveOptionsOf(true, others)).toEqual([
      { value: "start", label: "本盒最前" },
      { value: "end", label: "本盒最后" },
      { value: "area:b", label: "移到「书」" },
      { value: "area:c", label: "移到「唱片」" },
    ]);
  });

  it("自动排的盒子里位置说了不算，只有别的盒子", () => {
    expect(moveOptionsOf(false, others).map((option) => option.value)).toEqual(["area:b", "area:c"]);
  });
});

describe("选了“移到…”里的一项", () => {
  it("最前是第 0 位，最后给一个足够大的数，服务器会截到最后", () => {
    expect(targetOf("start", "a")).toEqual({ areaId: "a", index: 0 });
    expect(targetOf("end", "a")).toEqual({ areaId: "a", index: Number.MAX_SAFE_INTEGER });
  });

  it("别的盒子：排到那个盒子的最后", () => {
    expect(targetOf("area:b", "a")).toEqual({ areaId: "b", index: Number.MAX_SAFE_INTEGER });
  });

  it("哪儿都不去：未装盒里的“最前、最后”，选的还是本盒，认不出的值", () => {
    expect(targetOf("start", null)).toBeNull();
    expect(targetOf("end", null)).toBeNull();
    expect(targetOf("area:a", "a")).toBeNull();
    expect(targetOf("别的", "a")).toBeNull();
  });
});

describe("在本地的顺序里挪动", () => {
  it("还在这个盒子里就是换位置，向前向后都对", () => {
    expect(moveInDraft(["a", "b", "c", "d"], "c", "x", { areaId: "x", index: 0 })).toEqual([
      "c", "a", "b", "d",
    ]);
    expect(moveInDraft(["a", "b", "c", "d"], "a", "x", { areaId: "x", index: 2 })).toEqual([
      "b", "c", "a", "d",
    ]);
    // 位置超出了就放到最前或者最后
    expect(moveInDraft(["a", "b", "c"], "b", "x", { areaId: "x", index: 99 })).toEqual([
      "a", "c", "b",
    ]);
  });

  it("去别的盒子就是从这里拿走", () => {
    expect(moveInDraft(["a", "b", "c"], "b", "x", { areaId: "y", index: 0 })).toEqual(["a", "c"]);
  });

  it("在“未装盒”里整理：只能挪进盒子，一律从这儿拿走", () => {
    expect(
      moveInDraft(["a", "b"], "b", null, { areaId: "y", index: Number.MAX_SAFE_INTEGER }),
    ).toEqual(["a"]);
  });

  it("不在这儿的不动，也不改动传进来的那一个", () => {
    const order = ["a", "b"];
    expect(moveInDraft(order, "z", "x", { areaId: "x", index: 0 })).toBe(order);
    expect(order).toEqual(["a", "b"]);
  });
});
