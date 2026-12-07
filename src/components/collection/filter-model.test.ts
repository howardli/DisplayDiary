import { describe, expect, it } from "vitest";
import { BUILT_IN } from "@/lib/templates/built-in";
import type { ItemFilters } from "@/lib/items/types";
import { activeFiltersOf, filterFieldsOf, missingTagOf, viewHrefsOf } from "./filter-model";

const noFilters: ItemFilters = {
  q: undefined,
  category: undefined,
  template: BUILT_IN.game,
  tag: undefined,
  format: undefined,
  attributes: [],
  sort: "recent",
  page: 1,
};

const game = BUILT_IN.game;
const platform = game.edition.find((field) => field.key === "platform")!;

describe("模板里能筛的字段", () => {
  it("版本层的“形态”不单列：形态那一排已经能选", () => {
    expect(filterFieldsOf(game, undefined).map(({ layer, field }) => `${layer}.${field.key}`)).toEqual([
      "edition.platform",
      "edition.region",
    ]);
  });

  it("没有模板（自由添加）就没有能筛的字段", () => {
    expect(filterFieldsOf(undefined, undefined)).toEqual([]);
  });
});

describe("选了的条件", () => {
  it("什么都没选时是空的", () => {
    expect(activeFiltersOf(noFilters, [], filterFieldsOf(game, undefined))).toEqual([]);
  });

  it("类别写名字，认不出的类别只写“类别”", () => {
    const fields = filterFieldsOf(game, undefined);
    expect(activeFiltersOf({ ...noFilters, category: "game" }, [{ id: "game", name: "游戏" }], fields)).toEqual([
      { key: "category", label: "游戏", clear: { category: null } },
    ]);
    expect(activeFiltersOf({ ...noFilters, category: "zz" }, [], fields)[0].label).toBe("类别");
  });

  it("标签和形态照写，每一条都带着怎么去掉自己", () => {
    const fields = filterFieldsOf(game, undefined);
    expect(activeFiltersOf({ ...noFilters, tag: "Favorite", format: "digital" }, [], fields)).toEqual([
      { key: "tag", label: "Favorite", clear: { tag: null } },
      { key: "format", label: "数字", clear: { format: null } },
    ]);
  });

  it("模板里的字段：选项的名字；不是选项的值照值写", () => {
    const fields = filterFieldsOf(game, undefined);
    const option = platform.options![0];
    const filters: ItemFilters = {
      ...noFilters,
      attributes: [
        { layer: "edition", key: "platform", value: option.value },
        { layer: "edition", key: "region", value: "不知道的地方" },
      ],
    };
    expect(activeFiltersOf(filters, [], fields)).toEqual([
      { key: "edition.platform", label: option.label, clear: { "edition.platform": null } },
      { key: "edition.region", label: "不知道的地方", clear: { "edition.region": null } },
    ]);
  });
});

describe("选中的标签已经没有藏品在用了", () => {
  const tags = [{ id: "t1", name: "Favorite", count: 2 }];

  it("给这样的标签留一个选项；正常选着的、没选的都不用", () => {
    expect(missingTagOf({ ...noFilters, tag: "旧标签" }, tags)).toBe("旧标签");
    expect(missingTagOf({ ...noFilters, tag: "Favorite" }, tags)).toBeUndefined();
    expect(missingTagOf(noFilters, tags)).toBeUndefined();
  });
});

describe("切换视图时去的两个地址", () => {
  it("在首页和陈列架两页之间切换，带着条件", () => {
    expect(viewHrefsOf("pages", "/", { q: "a", page: "2" })).toEqual({
      grid: "/?q=a&page=2",
      shelf: "/shelf?q=a&page=2",
    });
  });

  it("留在盒子的页面上换排法：网格不带 view，陈列架带上", () => {
    expect(viewHrefsOf("inPlace", "/boxes/b1", { sort: "title" })).toEqual({
      grid: "/boxes/b1?sort=title",
      shelf: "/boxes/b1?sort=title&view=shelf",
    });
  });
});
