import { describe, expect, it } from "vitest";
import { TemplateSet, sortTemplates, templateOf, type TemplateInfo } from "./model";
import { BUILT_IN, FREE_TEMPLATE } from "./registry";
import type { OwnField } from "./fields";

const info = (id: string, name: string, builtIn = false): TemplateInfo => ({
  id,
  name,
  builtIn,
  hasFormat: builtIn,
  fields: [],
  suggestedTags: [],
});

const field: OwnField = {
  key: "f_00000001",
  layer: "item",
  label: "书衣状态",
  kind: "select",
  required: false,
  options: ["完好"],
};

describe("模板的先后", () => {
  it("自带的三个按书、唱片、游戏排在前面，自己建的按名字排在后面", () => {
    const sorted = sortTemplates([
      info("t-b", "手办"),
      info("game", "游戏", true),
      info("t-a", "电影"),
      info("music", "唱片", true),
      info("book", "书籍", true),
    ]);
    expect(sorted.map((template) => template.id)).toEqual(["book", "music", "game", "t-a", "t-b"]);
    expect(sorted.map((template) => template.name)).toEqual([
      "书籍",
      "唱片",
      "游戏",
      "电影",
      "手办",
    ]);
  });
});

describe("由模板信息算出实际用的字段", () => {
  it("没有模板就没有字段", () => {
    expect(templateOf(undefined)).toBeUndefined();
    expect(templateOf(null)).toBeUndefined();
  });

  it("自带的模板：字段来自代码里那一份，往上加的跟在后面", () => {
    const template: TemplateInfo = {
      ...info("book", "书籍", true),
      fields: [field],
      suggestedTags: ["想买"],
    };
    const def = templateOf(template)!;
    expect(def.id).toBe("book");
    expect(def.work).toEqual(BUILT_IN.book.work);
    expect(def.suggestedTags).toEqual(["想读", "在读", "已读", "想买"]);
    const item = def.item as { physical: { key: string }[] };
    expect(item.physical[item.physical.length - 1].key).toBe(field.key);
  });

  it("同一个模板信息算一次就够了", () => {
    const template = info("t", "测试");
    expect(templateOf(template)).toBe(templateOf(template));
  });
});

describe("一组模板", () => {
  const book = info("book", "书籍", true);
  const figure = info("t-figure", "手办");
  const set = new TemplateSet([book, figure]);

  it("按编号找，空编号找不到", () => {
    expect(set.get("book")).toBe(book);
    expect(set.get("nope")).toBeUndefined();
    expect(set.get(null)).toBeUndefined();
    expect(set.get(undefined)).toBeUndefined();
  });

  it("按编号给出实际用的字段", () => {
    expect(set.def("t-figure")?.id).toBe("t-figure");
    // 自己建的模板没有自带的字段，三层都是空的
    expect(set.def("t-figure")?.work).toEqual([]);
    expect(set.def("nope")).toBeUndefined();
  });

  it("按类别找出它用的模板；自由添加没有模板", () => {
    expect(set.forCategory({ templateId: "book" })).toBe(book);
    expect(set.forCategory({ templateId: "other-template" })).toBeUndefined();
    expect(set.forCategory({ templateId: null })).toBeUndefined();
    expect(set.forCategory(undefined)).toBeUndefined();
  });

  it("清单原样留着", () => {
    expect(set.list).toEqual([book, figure]);
  });
});

describe("自由添加不是模板，但也能用同一套代码读字段", () => {
  it("只有藏品层，藏品层只自带一个记扫到的条码的“条码”", () => {
    expect(FREE_TEMPLATE.hasEdition).toBe(false);
    expect(FREE_TEMPLATE.work).toEqual([]);
    expect(FREE_TEMPLATE.edition).toEqual([]);
    expect(FREE_TEMPLATE.item).toEqual([{ key: "barcode", label: "条码", kind: "text" }]);
    expect(FREE_TEMPLATE.barcodeKey).toBe("barcode");
    expect(FREE_TEMPLATE.suggestedTags).toEqual([]);
  });
});
