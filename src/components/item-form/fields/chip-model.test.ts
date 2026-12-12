import { describe, expect, it } from "vitest";
import {
  addTag,
  addTags,
  appendChips,
  canAddCustomOption,
  matchingOptions,
  matchingTags,
} from "./chip-model";

describe("appendChips", () => {
  it("按中英文逗号拆分、去重并遵守上限", () => {
    expect(appendChips(["黑胶"], "CD, 黑胶，卡带 , 磁带", 3)).toEqual(["黑胶", "CD", "卡带"]);
  });

  it("忽略空串和超长项", () => {
    expect(appendChips([], " ,  , 有效", 5)).toEqual(["有效"]);
    expect(appendChips([], "字".repeat(100), 5)).toEqual([]);
  });
});

describe("标签输入（addTag / matchingTags）", () => {
  it("清理标签名并按大小写去重", () => {
    expect(addTag(["RPG"], "# rpg ")).toBeNull();
    expect(addTag(["RPG"], "#  独立游戏  ")).toEqual(["RPG", "独立游戏"]);
    expect(addTag([], "   ")).toBeNull();
  });

  it("按中英文逗号拆分多个标签并去重（addTags）", () => {
    expect(addTags(["RPG"], "独立游戏，rpg, 收藏")).toEqual(["RPG", "独立游戏", "收藏"]);
    expect(addTags(["RPG"], " , ， ")).toBeNull();
  });

  it("从已用标签里过滤未选中的匹配项，最多 8 条", () => {
    const used = Array.from({ length: 12 }, (_, i) => `游戏${i}`);
    expect(matchingTags(used, ["游戏0"], "游戏")).toHaveLength(8);
    expect(matchingTags(used, ["游戏0"], "游戏")).not.toContain("游戏0");
    expect(matchingTags(used, [], "   ")).toEqual([]);
  });
});

describe("多选过滤与自定义项", () => {
  const options = [
    { value: "switch", label: "Nintendo Switch" },
    { value: "ps5", label: "PlayStation 5" },
  ];

  it("支持大小写不敏感匹配和自定义项判断，并把已选自定义项补进列表以便取消勾选", () => {
    expect(matchingOptions(options, "switch")).toEqual([options[0]]);
    expect(matchingOptions(options, "")).toEqual(options);
    expect(matchingOptions(options, "", ["Steam Deck", "switch"])).toEqual([
      { value: "Steam Deck", label: "Steam Deck" },
      ...options,
    ]);
    expect(matchingOptions(options, "deck", ["Steam Deck", "switch"])).toEqual([
      { value: "Steam Deck", label: "Steam Deck" },
    ]);
    expect(canAddCustomOption(true, ["switch"], "Steam Deck")).toBe(true);
    expect(canAddCustomOption(true, ["Steam Deck"], "Steam Deck")).toBe(false);
    expect(canAddCustomOption(false, [], "Steam Deck")).toBe(false);
  });
});
