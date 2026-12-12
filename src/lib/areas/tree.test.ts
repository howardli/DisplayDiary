import { describe, expect, it } from "vitest";
import {
  ancestorsOf,
  canReparent,
  checkDeleteMove,
  deleteTargetsOf,
  descendantIdsOf,
  flattenAreaTree,
  pickSubtreePreview,
  previewSourceIds,
  reparentTargetsOf,
  subtreeIdsOf,
  subtreeTotalOf,
  type AreaTreeNode,
} from "./tree.ts";

// 样例树：
// - 游戏 (g)
//   - Switch (sw)
//     - 限定版 (ltd)
//   - PS5 (ps5)
// - 书房 (study)
//   - 上层 (top)
// - 唱片 (music)
const SAMPLE: AreaTreeNode[] = [
  { id: "g", name: "游戏", parentId: null },
  { id: "study", name: "书房", parentId: null },
  { id: "music", name: "唱片", parentId: null },
  { id: "sw", name: "Switch", parentId: "g" },
  { id: "ps5", name: "PS5", parentId: "g" },
  { id: "ltd", name: "限定版", parentId: "sw" },
  { id: "top", name: "上层", parentId: "study" },
];

describe("flattenAreaTree", () => {
  it("按先序展开，顶层路径就是名字，子盒用斜杠拼接路径", () => {
    expect(flattenAreaTree(SAMPLE)).toEqual([
      { id: "g", name: "游戏", parentId: null, path: "游戏", depth: 0 },
      { id: "sw", name: "Switch", parentId: "g", path: "游戏 / Switch", depth: 1 },
      { id: "ltd", name: "限定版", parentId: "sw", path: "游戏 / Switch / 限定版", depth: 2 },
      { id: "ps5", name: "PS5", parentId: "g", path: "游戏 / PS5", depth: 1 },
      { id: "study", name: "书房", parentId: null, path: "书房", depth: 0 },
      { id: "top", name: "上层", parentId: "study", path: "书房 / 上层", depth: 1 },
      { id: "music", name: "唱片", parentId: null, path: "唱片", depth: 0 },
    ]);
  });

  it("不同父盒下的同名子盒靠路径清楚区分", () => {
    const nodes: AreaTreeNode[] = [
      { id: "a", name: "书架 A", parentId: null },
      { id: "b", name: "书架 B", parentId: null },
      { id: "a1", name: "上层", parentId: "a" },
      { id: "b1", name: "上层", parentId: "b" },
    ];
    expect(flattenAreaTree(nodes).map((entry) => entry.path)).toEqual([
      "书架 A",
      "书架 A / 上层",
      "书架 B",
      "书架 B / 上层",
    ]);
  });
});

describe("ancestorsOf 与 subtreeIdsOf", () => {
  it("返回从顶层到父盒的面包屑（不含自己）", () => {
    expect(ancestorsOf(SAMPLE, "g")).toEqual([]);
    expect(ancestorsOf(SAMPLE, "sw")).toEqual([{ id: "g", name: "游戏" }]);
    expect(ancestorsOf(SAMPLE, "ltd")).toEqual([
      { id: "g", name: "游戏" },
      { id: "sw", name: "Switch" },
    ]);
  });

  it("按先序返回整棵子树与后代集合", () => {
    expect(subtreeIdsOf(SAMPLE, "g")).toEqual(["g", "sw", "ltd", "ps5"]);
    expect([...descendantIdsOf(SAMPLE, "g")]).toEqual(["sw", "ltd", "ps5"]);
    expect([...descendantIdsOf(SAMPLE, "ltd")]).toEqual([]);
  });

  it("遇到脏数据成环时不会死循环", () => {
    const cyclic: AreaTreeNode[] = [
      { id: "a", name: "A", parentId: "b" },
      { id: "b", name: "B", parentId: "a" },
    ];
    expect(ancestorsOf(cyclic, "a")).toEqual([{ id: "b", name: "B" }]);
    expect(subtreeIdsOf(cyclic, "a")).toEqual(["a", "b"]);
  });
});

describe("canReparent 与目标过滤", () => {
  const flat = flattenAreaTree(SAMPLE);

  it("不能移进自己或自己的后代，能移到顶层或别的分支", () => {
    expect(canReparent(SAMPLE, "g", null)).toBe(true);
    expect(canReparent(SAMPLE, "g", "g")).toBe(false);
    expect(canReparent(SAMPLE, "g", "sw")).toBe(false);
    expect(canReparent(SAMPLE, "g", "ltd")).toBe(false);
    expect(canReparent(SAMPLE, "g", "study")).toBe(true);
    expect(canReparent(SAMPLE, "ltd", "g")).toBe(true);
  });

  it("移动盒子的可选目标排除自己、当前父盒和后代", () => {
    expect(reparentTargetsOf(flat, "sw").map((entry) => entry.id)).toEqual([
      "ps5",
      "study",
      "top",
      "music",
    ]);
    expect(reparentTargetsOf(flat, "g").map((entry) => entry.id)).toEqual([
      "study",
      "top",
      "music",
    ]);
  });

  it("删除盒子的挪去目标排除自己和后代，但保留当前父盒", () => {
    expect(deleteTargetsOf(flat, "sw").map((entry) => entry.id)).toEqual([
      "g",
      "ps5",
      "study",
      "top",
      "music",
    ]);
    expect(deleteTargetsOf(flat, "g").map((entry) => entry.id)).toEqual([
      "study",
      "top",
      "music",
    ]);
  });
});

describe("子树统计与封面预览", () => {
  const counts = new Map<string | null, number>([
    ["g", 1],
    ["sw", 0],
    ["ltd", 2],
    ["ps5", 4],
    ["study", 0],
    ["top", 0],
    ["music", 5],
  ]);

  it("汇总整棵子树的藏品总数", () => {
    expect(subtreeTotalOf(SAMPLE, "g", counts)).toBe(7);
    expect(subtreeTotalOf(SAMPLE, "sw", counts)).toBe(2);
    expect(subtreeTotalOf(SAMPLE, "study", counts)).toBe(0);
  });

  it("只收集凑够 3 张封面所需的最少有藏品节点", () => {
    // g 有 1 件，sw 有 0 件跳过，ltd 有 2 件，累计 3 件，不用再查 ps5
    expect(previewSourceIds(SAMPLE, ["g", "study", "music"], counts, 3)).toEqual([
      "g",
      "ltd",
      "music",
    ]);
  });

  it("按先序从自己和子盒子顺次拼出最多 3 张预览", () => {
    const previews = new Map<string, string[]>([
      ["g", ["g-1"]],
      ["ltd", ["ltd-1", "ltd-2"]],
      ["ps5", ["ps5-1", "ps5-2"]],
    ]);
    expect(pickSubtreePreview(SAMPLE, "g", previews, 3)).toEqual(["g-1", "ltd-1", "ltd-2"]);
    expect(pickSubtreePreview(SAMPLE, "sw", previews, 3)).toEqual(["ltd-1", "ltd-2"]);
    expect(pickSubtreePreview(SAMPLE, "study", previews, 3)).toEqual([]);
  });
});

describe("checkDeleteMove", () => {
  it("空盒无需目标，有藏品必须选非后代盒子，只有子盒可以挪回首页", () => {
    expect(checkDeleteMove(SAMPLE, "music", { hasItems: false, moveTo: undefined })).toBeNull();
    expect(checkDeleteMove(SAMPLE, "g", { hasItems: true, moveTo: null })).toContain("还有藏品");
    expect(checkDeleteMove(SAMPLE, "g", { hasItems: true, moveTo: "sw" })).toContain("还有藏品");
    expect(checkDeleteMove(SAMPLE, "g", { hasItems: true, moveTo: "study" })).toBeNull();
    expect(checkDeleteMove(SAMPLE, "g", { hasItems: false, moveTo: undefined })).toContain("还有子盒子");
    expect(checkDeleteMove(SAMPLE, "g", { hasItems: false, moveTo: null })).toBeNull();
  });

  it("挪过去的子盒子和目标位置已有子盒重名时拦住（不分大小写）", () => {
    const nodes: AreaTreeNode[] = [
      { id: "a", name: "书架 A", parentId: null },
      { id: "b", name: "书架 B", parentId: null },
      { id: "a1", name: "Top", parentId: "a" },
      { id: "b1", name: "top", parentId: "b" },
    ];
    expect(checkDeleteMove(nodes, "a", { hasItems: false, moveTo: "b" })).toContain("「Top」");
    expect(checkDeleteMove(nodes, "a", { hasItems: false, moveTo: null })).toBeNull();
  });
});
