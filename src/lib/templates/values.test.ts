import { describe, expect, it } from "vitest";
import { type FieldDef, type TemplateDef } from "./definition.ts";
import { BUILT_IN } from "./built-in.ts";
import { isFormat, layerFields, valueLabel, fieldValueLabel, badgeLabels, subtitleLabel, editionSummary } from "./values.ts";

describe("取值的显示文字", () => {
  const platform = layerFields(BUILT_IN.game, "edition").find((f) => f.key === "platform")!;

  it("候选项显示标签，自定义的照原样显示", () => {
    expect(valueLabel(platform, "switch")).toBe("Switch");
    expect(valueLabel(platform, "我自己的平台")).toBe("我自己的平台");
  });

  it("多选用顿号连起来，空值不占位", () => {
    expect(fieldValueLabel(platform, ["ps5", "steam"])).toBe("PS5、Steam");
    expect(fieldValueLabel(platform, [])).toBe("");
    expect(fieldValueLabel(platform, undefined)).toBe("");
  });

  it("布尔值和带单位的数字", () => {
    const opened: FieldDef = { key: "opened", label: "开盒了吗", kind: "boolean" };
    expect(valueLabel(opened, true)).toBe("是");
    expect(valueLabel(opened, false)).toBe("否");
    const weight: FieldDef = { key: "weightG", label: "重量", kind: "number", unit: "g" };
    expect(valueLabel(weight, 3.7)).toBe("3.7 g");
  });

  it("isFormat 只认实体和数字", () => {
    expect(isFormat("physical")).toBe(true);
    expect(isFormat("digital")).toBe(true);
    expect(isFormat("Physical")).toBe(false);
    expect(isFormat(undefined)).toBe(false);
  });
});

describe("卡片和联想上怎么显示", () => {
  const game = BUILT_IN.game;
  const edition = {
    format: "physical",
    platform: ["ps5", "steam"],
    editionName: "标准版",
    region: "hk-zh",
  };

  it("角标是版本层上的取值，副标题取模板说的那一层", () => {
    expect(badgeLabels(game, edition)).toEqual(["PS5", "Steam"]);
    expect(subtitleLabel(game, {}, edition)).toBe("标准版 · 港中版");
  });

  it("一个版本的说明：角标在前，副标题在后", () => {
    expect(editionSummary(game, edition)).toBe("PS5、Steam · 标准版 · 港中版");
  });

  it("副标题记在作品层的模板，从作品上取", () => {
    const byWork: TemplateDef = { ...game, subtitleLayer: "work", subtitle: ["developer"] };
    expect(subtitleLabel(byWork, { developer: "Nintendo" }, edition)).toBe("Nintendo");
    // 版本的说明里不带上作品层的副标题
    expect(editionSummary(byWork, edition)).toBe("PS5、Steam");
  });

  it("没有版本、没有取值时什么都不显示", () => {
    expect(badgeLabels(game, null)).toEqual([]);
    expect(subtitleLabel(game, {}, null)).toBe("");
    expect(editionSummary(game, undefined)).toBe("");
    expect(editionSummary(game, {})).toBe("");
  });
});
