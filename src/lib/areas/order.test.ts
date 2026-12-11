import { describe, expect, it } from "vitest";
import {
  AREA_SORT_LABELS,
  AREA_SORTS,
  BOX_SORT_LABELS,
  BOX_SORTS,
  insertAt,
  isAreaSort,
  isBoxSort,
} from "./order.ts";

describe("盒子里的卡片按什么排", () => {
  it("只有这几种，别的值不认", () => {
    expect(AREA_SORTS).toEqual(["manual", "recent", "acquired", "title"]);
    for (const sort of AREA_SORTS) expect(isAreaSort(sort), sort).toBe(true);
    expect(isAreaSort("position")).toBe(false);
    expect(isAreaSort("")).toBe(false);
    expect(isAreaSort(undefined)).toBe(false);
    expect(isAreaSort(null)).toBe(false);
  });

  it("每一种都有一个给人看的名字，后三种和搜索结果的排序是同一套", () => {
    expect(Object.keys(AREA_SORT_LABELS).sort()).toEqual([...AREA_SORTS].sort());
    expect(AREA_SORT_LABELS).toEqual({
      manual: "手动排列",
      recent: "最近录入",
      acquired: "最近入手",
      title: "名称",
    });
  });
});

describe("首页的盒子按什么排", () => {
  it("只有这几种，别的值不认", () => {
    expect(BOX_SORTS).toEqual(["manual", "recent", "title"]);
    for (const sort of BOX_SORTS) expect(isBoxSort(sort), sort).toBe(true);
    // 盒子没有“入手”这回事，盒子里藏品的那几种不能照搬
    expect(isBoxSort("acquired")).toBe(false);
    expect(isBoxSort("")).toBe(false);
    expect(isBoxSort(undefined)).toBe(false);
    expect(isBoxSort(null)).toBe(false);
  });

  it("每一种都有一个给人看的名字，“手动排列”和“名称”叫得和盒子里的一样", () => {
    expect(Object.keys(BOX_SORT_LABELS).sort()).toEqual([...BOX_SORTS].sort());
    expect(BOX_SORT_LABELS).toEqual({ manual: "手动排列", recent: "最近新建", title: "名称" });
    expect(BOX_SORT_LABELS.manual).toBe(AREA_SORT_LABELS.manual);
    expect(BOX_SORT_LABELS.title).toBe(AREA_SORT_LABELS.title);
  });
});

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
