import { describe, expect, it } from "vitest";
import {
  buildTemplateInput,
  errorsAt,
  layersOf,
  moveDraftField,
  neighborOf,
  removedFieldCount,
  type DraftRow,
} from "./draft-model";

const row = (uid: string, layer: DraftRow["layer"], extra: Partial<DraftRow> = {}): DraftRow => ({
  uid,
  layer,
  label: uid,
  kind: "text",
  required: false,
  options: [],
  format: undefined,
  ...extra,
});

describe("模板草稿纯计算（draft-model）", () => {
  it("同层内查找相邻行并挪动，跨层不互相串位", () => {
    const fields = [row("w1", "work"), row("i1", "item"), row("w2", "work")];
    expect(neighborOf(fields, 0, 1)).toBe(2);
    expect(neighborOf(fields, 0, -1)).toBeUndefined();
    expect(neighborOf(fields, 1, 1)).toBeUndefined();

    expect(moveDraftField(fields, 0, 1).map((f) => f.uid)).toEqual(["w2", "i1", "w1"]);
    expect(moveDraftField(fields, 1, 1).map((f) => f.uid)).toEqual(["w1", "i1", "w2"]);
  });

  it("自带模板只允许藏品层，自建模板开放三层", () => {
    expect(layersOf({ builtIn: true })).toEqual(["item"]);
    expect(layersOf({ builtIn: false })).toEqual(["work", "edition", "item"]);
    expect(layersOf(undefined)).toEqual(["work", "edition", "item"]);
  });

  it("统计被删掉的已存字段并按行提取字段错误", () => {
    expect(removedFieldCount([{ key: "a" }, { key: "b" }], [{ key: "b" }, {}])).toBe(1);
    expect(errorsAt({ "1.label": "必填", "1.options": "至少一项", "2.label": "重复" }, 1)).toEqual({
      label: "必填",
      options: "至少一项",
    });
    expect(errorsAt({ "1.label": "必填" }, 0)).toBeUndefined();
  });

  it("提交前过滤掉全空的新增行并剥离 uid", () => {
    const input = buildTemplateInput({
      template: undefined,
      builtIn: undefined,
      name: "手办",
      hasFormat: false,
      fields: [
        row("u1", "item", { label: "比例" }),
        row("u2", "item", { label: "   " }),
      ],
      suggestedTags: ["限定"],
    });
    expect(input.fields).toHaveLength(1);
    expect(input.fields[0]).not.toHaveProperty("uid");
    expect(input.fields[0].label).toBe("比例");
  });
});
