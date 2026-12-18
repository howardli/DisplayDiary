import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN } from "@/lib/templates/built-in";
import {
  buildTemplateInput,
  errorsAt,
  fitKind,
  layersOf,
  moveDraftField,
  neighborOf,
  newRowId,
  removedFieldCount,
  withByline,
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

  it("提交前去掉全空的新增行并剥离 uid；填了一点儿的（哪怕只写了提示）照交，好让“请填写字段的名称”指得到它", () => {
    const input = buildTemplateInput({
      builtIn: undefined,
      name: "手办",
      hasFormat: false,
      fields: [
        row("u1", "item", { label: "比例" }),
        row("u2", "item", { label: "   " }),
        row("u3", "item", { label: "", placeholder: "比如 1/7" }),
      ],
      suggestedTags: ["限定"],
      slot: null,
    });
    expect(input.fields.map((field) => [field.label, field.placeholder])).toEqual([
      ["比例", undefined],
      ["", "比如 1/7"],
    ]);
    expect(input.fields[0]).not.toHaveProperty("uid");
    expect(input.fields[0].label).toBe("比例");
    // 封面的形状照着交上去
    expect(input.slot).toBeNull();
    expect(
      buildTemplateInput({ builtIn: undefined, name: "画册", hasFormat: false, fields: [], suggestedTags: [], slot: 0.7 }).slot,
    ).toBe(0.7);
    // 预制的类别形状定死了：交上去的是空的，服务器也不看
    expect(
      buildTemplateInput({ builtIn: BUILT_IN.book, name: "书籍", hasFormat: true, fields: [], suggestedTags: [], slot: 1 }).slot,
    ).toBeNull();
  });

  it("署名只有一个：勾上一个，别的行上的就去掉；去掉自己的不动别的", () => {
    const rows = [row("a", "work"), row("b", "work"), row("c", "edition")];
    expect(withByline(rows, 0, true).map((field) => field.byline)).toEqual([true, undefined, undefined]);
    // 再勾另一个：上一个自动去掉
    expect(withByline(withByline(rows, 0, true), 1, true).map((field) => field.byline)).toEqual([
      undefined,
      true,
      undefined,
    ]);
    // 去掉自己的：本来就没有的行保持原样（同一个对象）
    const marked = withByline(rows, 1, true);
    const cleared = withByline(marked, 1, false);
    expect(cleared.every((field) => field.byline === undefined)).toBe(true);
    expect(cleared[0]).toBe(marked[0]);
    // 原来那一份不动
    expect(rows.every((field) => field.byline === undefined)).toBe(true);
  });

  it("换了类型：新类型用不上的东西跟着去掉，用得上的留着", () => {
    // 多选：候选项和提示都留着（还没选时的按钮上显示它），单位只给数字，不留
    expect(
      fitKind(row("a", "edition", { kind: "multiselect", options: ["A"], placeholder: "可以选多个", unit: "分钟" })),
    ).toMatchObject({ options: ["A"], placeholder: "可以选多个", unit: undefined });
    // 数字：提示和单位都留着，候选项不留
    expect(
      fitKind(row("a", "edition", { kind: "number", options: ["A"], placeholder: "分钟数", unit: "分钟" })),
    ).toMatchObject({ options: [], placeholder: "分钟数", unit: "分钟" });
    // 文本：有提示，没有单位
    expect(fitKind(row("a", "edition", { placeholder: "如 二版三印", unit: "分钟" }))).toMatchObject({
      placeholder: "如 二版三印",
      unit: undefined,
    });
    // 单选、日期、是否：没有写提示的地方
    for (const kind of ["select", "date", "boolean"] as const) {
      expect(fitKind(row("a", "edition", { kind, placeholder: "没有地方显示", unit: "分钟" })), kind).toMatchObject({
        placeholder: undefined,
        unit: undefined,
      });
    }
    // 署名只有基本信息的文本字段能当：换成数字，或者本来就不在基本信息里，都不留
    expect(fitKind(row("a", "work", { byline: true }))).toMatchObject({ byline: true });
    expect(fitKind(row("a", "work", { kind: "number", byline: true }))).toMatchObject({ byline: undefined });
    expect(fitKind(row("a", "edition", { byline: true }))).toMatchObject({ byline: undefined });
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
