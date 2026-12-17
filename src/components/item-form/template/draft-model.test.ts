import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN } from "@/lib/templates/built-in";
import {
  buildTemplateInput,
  errorsAt,
  layersOf,
  moveDraftField,
  neighborOf,
  newRowId,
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

  it("能加字段的是三层，去掉预制的定义里定死的：内置的类别只能往藏品上加，自己建的三层都能加", () => {
    for (const template of [BUILT_IN.book, BUILT_IN.music, BUILT_IN.game]) {
      expect(layersOf(template), template.id).toEqual(["item"]);
    }
    expect(layersOf({ closed: ["edition"] })).toEqual(["work", "item"]);
    expect(layersOf({})).toEqual(["work", "edition", "item"]);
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

describe("新加的行在界面上用的编号", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("是 32 位的十六进制，两次造出来的不一样", () => {
    const first = newRowId();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(newRowId()).not.toBe(first);
  });

  it("不靠 crypto.randomUUID：用局域网的地址打开页面时它不存在，照样要造得出来", () => {
    // 照那种页面上的样子：crypto 上只有 getRandomValues
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    expect(crypto.randomUUID).toBeUndefined();
    expect(() => newRowId()).not.toThrow();
  });
});
