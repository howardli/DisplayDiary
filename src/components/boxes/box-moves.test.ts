import { describe, expect, it } from "vitest";
import { moveOptionsOf, targetOf } from "./box-moves";

const others = [
  { id: "b", name: "书" },
  { id: "c", name: "唱片" },
];

describe("“移到…”里的选项", () => {
  it("只有别的盒子：在自己的盒子里调先后是拖着排，没有“本盒最前、最后”", () => {
    expect(moveOptionsOf(others)).toEqual([
      { value: "area:b", label: "移到「书」" },
      { value: "area:c", label: "移到「唱片」" },
    ]);
  });

  it("没有别的盒子就没有选项", () => {
    expect(moveOptionsOf([])).toEqual([]);
  });
});

describe("选了“移到…”里的一项", () => {
  it("排到那个盒子的最后：给一个足够大的数，服务器会截到最后", () => {
    expect(targetOf("area:b")).toEqual({ areaId: "b", index: Number.MAX_SAFE_INTEGER });
  });

  it("认不出的值是哪儿都不去", () => {
    expect(targetOf("")).toBeNull();
    expect(targetOf("别的")).toBeNull();
  });
});
