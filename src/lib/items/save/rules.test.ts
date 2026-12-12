import { describe, expect, it } from "vitest";
import { builtInTemplate } from "../../templates/built-in.ts";
import {
  normalizeItemPhotos,
  parseEditionLayerForSave,
  resolveEditionCoverMediaId,
} from "./rules.ts";

describe("normalizeItemPhotos", () => {
  it("数字版清空实物照片", () => {
    expect(
      normalizeItemPhotos([{ mediaId: "m1", isCover: true }], "digital"),
    ).toEqual([]);
  });

  it("实物版未指定主图或指定多张主图时，一律以第一张为主图", () => {
    expect(
      normalizeItemPhotos(
        [
          { mediaId: "m1", isCover: false },
          { mediaId: "m2", isCover: false },
        ],
        "physical",
      ),
    ).toEqual([
      { mediaId: "m1", isCover: true },
      { mediaId: "m2", isCover: false },
    ]);

    expect(
      normalizeItemPhotos(
        [
          { mediaId: "m1", isCover: true },
          { mediaId: "m2", isCover: true },
        ],
        "physical",
      ),
    ).toEqual([
      { mediaId: "m1", isCover: true },
      { mediaId: "m2", isCover: false },
    ]);
  });

  it("实物版恰好指定一张主图时保持原样", () => {
    const input = [
      { mediaId: "m1", isCover: false },
      { mediaId: "m2", isCover: true },
    ];
    expect(normalizeItemPhotos(input, "physical")).toEqual(input);
  });
});

describe("resolveEditionCoverMediaId", () => {
  it("只有数字版且是自己的版本才更新官方封面", () => {
    expect(resolveEditionCoverMediaId("digital", true, "m1")).toBe("m1");
    expect(resolveEditionCoverMediaId("digital", true, undefined)).toBeNull();
    expect(resolveEditionCoverMediaId("digital", false, "m1")).toBeUndefined();
    expect(resolveEditionCoverMediaId("physical", true, "m1")).toBeUndefined();
  });
});

describe("parseEditionLayerForSave", () => {
  const game = builtInTemplate("game")!;

  it("新建版本时若模板区分形态但未选形态，记一条 edition.format 错误", () => {
    const fieldErrors: Record<string, string> = {};
    const result = parseEditionLayerForSave({
      rawEdition: { platform: ["switch"] },
      template: game,
      creating: true,
      storedFormat: null,
      fieldErrors,
    });
    expect(result.format).toBeUndefined();
    expect(fieldErrors["edition.format"]).toBeTruthy();
  });

  it("修改自己填的版本时，提交里没带形态会保留原来的 storedFormat", () => {
    const fieldErrors: Record<string, string> = {};
    const result = parseEditionLayerForSave({
      rawEdition: { platform: ["switch"] },
      template: { ...game, hasFormat: false },
      creating: false,
      storedFormat: "physical",
      fieldErrors,
    });
    expect(result.format).toBe("physical");
    expect(result.attributes.format).toBe("physical");
    expect(fieldErrors).toEqual({});
  });
});
