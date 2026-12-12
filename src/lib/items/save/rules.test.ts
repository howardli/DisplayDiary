import { describe, expect, it } from "vitest";
import { builtInTemplate } from "../../templates/built-in.ts";
import type { TemplateDef } from "../../templates/definition.ts";
import { normalizeItemPhotos, parseItemLayerForSave } from "./rules.ts";

describe("normalizeItemPhotos", () => {
  it("未指定主图或指定多张主图时，一律以第一张为主图", () => {
    expect(
      normalizeItemPhotos([
        { mediaId: "m1", isCover: false },
        { mediaId: "m2", isCover: false },
      ]),
    ).toEqual([
      { mediaId: "m1", isCover: true },
      { mediaId: "m2", isCover: false },
    ]);

    expect(
      normalizeItemPhotos([
        { mediaId: "m1", isCover: true },
        { mediaId: "m2", isCover: true },
      ]),
    ).toEqual([
      { mediaId: "m1", isCover: true },
      { mediaId: "m2", isCover: false },
    ]);
  });

  it("恰好指定一张主图时保持原样", () => {
    const input = [
      { mediaId: "m1", isCover: false },
      { mediaId: "m2", isCover: true },
    ];
    expect(normalizeItemPhotos(input)).toEqual(input);
  });
});

describe("parseItemLayerForSave", () => {
  const game: TemplateDef = {
    ...builtInTemplate("game")!,
    item: {
      physical: [{ key: "shelf", label: "书架", kind: "text" }],
      digital: [{ key: "account", label: "账号", kind: "text" }],
    },
  };

  it("区分形态的模板未选形态时，记一条 item.format 错误", () => {
    const fieldErrors: Record<string, string> = {};
    const result = parseItemLayerForSave({
      rawItem: {},
      template: game,
      fieldErrors,
    });
    expect(result.format).toBeUndefined();
    expect(fieldErrors["item.format"]).toBe("请选择实体还是数字");
  });

  it("选了数字版时保留形态和数字专属字段，丢掉实体专属字段", () => {
    const fieldErrors: Record<string, string> = {};
    const result = parseItemLayerForSave({
      rawItem: { format: "digital", shelf: "书房", account: "Steam" },
      template: game,
      fieldErrors,
    });
    expect(result).toEqual({
      format: "digital",
      attributes: { format: "digital", account: "Steam" },
    });
    expect(fieldErrors).toEqual({});
  });
});
