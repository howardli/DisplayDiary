import { describe, expect, it } from "vitest";
import { boxMoveOptionsOf, boxTargetOf, moveOptionsOf, targetOf } from "./box-moves";

const others = [
  { id: "b", name: "书" },
  { id: "c", name: "Switch", path: "游戏 / Switch" },
];

describe("藏品的“移到…”选项", () => {
  it("只有别的盒子，带路径时显示路径，没有“本盒最前、最后”", () => {
    expect(moveOptionsOf(others)).toEqual([
      { value: "area:b", label: "移到「书」" },
      { value: "area:c", label: "移到「游戏 / Switch」" },
    ]);
  });

  it("没有别的盒子就没有选项", () => {
    expect(moveOptionsOf([])).toEqual([]);
  });
});

describe("选了藏品“移到…”里的一项", () => {
  it("排到那个盒子的最后：给一个足够大的数，服务器会截到最后", () => {
    expect(targetOf("area:b")).toEqual({ areaId: "b", index: Number.MAX_SAFE_INTEGER });
  });

  it("认不出的值是哪儿都不去", () => {
    expect(targetOf("")).toBeNull();
    expect(targetOf("root")).toBeNull();
    expect(targetOf("别的")).toBeNull();
  });
});

describe("盒子的“移到…”选项与解析", () => {
  it("子盒子最前面带“移到首页”，顶层盒子不带", () => {
    expect(boxMoveOptionsOf(others, true)).toEqual([
      { value: "root", label: "移到首页" },
      { value: "area:b", label: "移到「书」" },
      { value: "area:c", label: "移到「游戏 / Switch」" },
    ]);
    expect(boxMoveOptionsOf(others, false)).toEqual([
      { value: "area:b", label: "移到「书」" },
      { value: "area:c", label: "移到「游戏 / Switch」" },
    ]);
  });

  it("解析盒子的移动目标：首页或指定父盒", () => {
    expect(boxTargetOf("root")).toEqual({ parentId: null });
    expect(boxTargetOf("area:c")).toEqual({ parentId: "c" });
    expect(boxTargetOf("")).toBeNull();
    expect(boxTargetOf("未知")).toBeNull();
  });
});
