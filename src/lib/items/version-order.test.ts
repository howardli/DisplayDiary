import { describe, expect, it } from "vitest";
import {
  filterChoices,
  filterField,
  matchesFilter,
  sortVersions,
  valuesOf,
  type Preference,
} from "./version-order.ts";
import { BUILT_IN, FREE_TEMPLATE } from "../templates/built-in.ts";
import { findField } from "../templates/values.ts";

const platform = findField(BUILT_IN.game, "edition", "platform");
const region = findField(BUILT_IN.game, "edition", "region");
const mediaFormat = findField(BUILT_IN.music, "edition", "mediaFormat");
if (!platform || !region || !mediaFormat) throw new Error("模板里没有要用的字段");

// 这个人平时收的：PS5 三件、Switch 一件、日版两件
const preferences: Preference[] = [
  { field: platform, counts: new Map([["ps5", 3], ["switch", 1]]) },
  { field: region, counts: new Map([["jp", 2]]) },
];

const version = (name: string, platforms: string[], regionValue: string, itemCount = 0) => ({
  name,
  itemCount,
  editionAttributes: { platform: platforms, region: regionValue },
});

const names = (versions: { name: string }[]) => versions.map((item) => item.name);

describe("给一个作品的版本排序", () => {
  it("先用过的排前面，其余保持原来的先后", () => {
    const sorted = sortVersions(
      [version("甲", ["switch"], "us"), version("乙", ["ps4"], "jp"), version("丙", ["switch"], "jp", 2)],
      preferences,
    );

    expect(names(sorted)).toEqual(["丙", "甲", "乙"]);
  });

  it("都没用过时按这个人平时收得多的排：先比平台，再比地区", () => {
    const sorted = sortVersions(
      [
        version("Switch 日版", ["switch"], "jp"),
        version("PS4 日版", ["ps4"], "jp"),
        version("PS5 美版", ["ps5"], "us"),
      ],
      preferences,
    );

    // PS5 收得最多；Switch 和 PS4 都收得少，但 Switch 有一件，所以排在 PS4 前面
    expect(names(sorted)).toEqual(["PS5 美版", "Switch 日版", "PS4 日版"]);
  });

  it("平台一样时，地区收得多的在前", () => {
    const sorted = sortVersions(
      [version("PS5 美版", ["ps5"], "us"), version("PS5 日版", ["ps5"], "jp")],
      preferences,
    );

    expect(names(sorted)).toEqual(["PS5 日版", "PS5 美版"]);
  });

  it("用过的优先于习惯", () => {
    const sorted = sortVersions(
      [version("PS5 美版", ["ps5"], "us"), version("Switch 日版", ["switch"], "jp", 1)],
      preferences,
    );

    expect(names(sorted)).toEqual(["Switch 日版", "PS5 美版"]);
  });

  it("多选的字段里有一个收得多就够了", () => {
    const sorted = sortVersions(
      [
        { name: "PC、PS4", itemCount: 0, editionAttributes: { platform: ["pc", "ps4"], region: "us" } },
        { name: "PC、Switch", itemCount: 0, editionAttributes: { platform: ["pc", "switch"], region: "us" } },
      ],
      preferences,
    );

    expect(names(sorted)).toEqual(["PC、Switch", "PC、PS4"]);
  });

  it("没有习惯可看时（比如书），保持原来的先后", () => {
    const versions = [version("甲", ["pc"], "us"), version("乙", ["ps5"], "jp")];

    expect(sortVersions(versions, [])).toEqual(versions);
  });
});

describe("版本在某个字段上的取值", () => {
  it("多选的是数组，其余是一项；没填、填了别的类型都是空的", () => {
    expect(valuesOf(platform, { platform: ["switch", "ps5"] })).toEqual(["switch", "ps5"]);
    expect(valuesOf(platform, { platform: ["switch", 3] })).toEqual(["switch"]);
    expect(valuesOf(region, { region: "jp" })).toEqual(["jp"]);
    expect(valuesOf(region, { region: "" })).toEqual([]);
    expect(valuesOf(region, {})).toEqual([]);
    expect(valuesOf(region, { region: 7 })).toEqual([]);
  });
});

describe("筛选标签", () => {
  it("游戏按平台筛，唱片按介质筛；书和自由添加没有可筛的字段", () => {
    expect(filterField(BUILT_IN.game)?.key).toBe("platform");
    expect(filterField(BUILT_IN.music)?.key).toBe("mediaFormat");
    expect(filterField(BUILT_IN.book)).toBeUndefined();
    expect(filterField(FREE_TEMPLATE)).toBeUndefined();
  });

  it("标签照第一次出现的先后，不重复，显示的是名字", () => {
    const versions = [
      version("一", ["switch"], "jp"),
      version("二", ["ps5", "switch"], "us"),
      version("三", ["pc"], "global"),
    ];

    expect(filterChoices(platform, versions)).toEqual([
      { value: "switch", label: "Switch" },
      { value: "ps5", label: "PS5" },
      { value: "pc", label: "PC" },
    ]);
  });

  it("没选标签时都算符合；选了就看它的取值里有没有", () => {
    const both = version("二", ["ps5", "switch"], "us");

    expect(matchesFilter(platform, both, null)).toBe(true);
    expect(matchesFilter(platform, both, "switch")).toBe(true);
    expect(matchesFilter(platform, both, "pc")).toBe(false);
  });
});
