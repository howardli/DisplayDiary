import { describe, expect, it } from "vitest";
import { TemplateSet, sortTemplates, templateOf, withTemplate, type TemplateInfo } from "./model.ts";
import type { OwnField } from "./fields.ts";
import { BUILT_IN, FREE_TEMPLATE } from "./built-in.ts";

// id 用预制的编号时，合成出来的字段带着那一份预制的定义（见 templateOf）
const info = (id: string, name: string, hasFormat = false): TemplateInfo => ({
  id,
  name,
  hasFormat,
  fields: [],
  suggestedTags: [],
  slot: null,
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
  it("按名字排好：预制的和自己建的不分先后，传进来的那一份不动", () => {
    const list = [info("t-b", "手办"), info("game", "游戏", true), info("t-a", "电影"), info("music", "唱片", true)];
    const sorted = sortTemplates(list);
    expect(sorted.map((template) => template.name)).toEqual(["唱片", "电影", "手办", "游戏"]);
    expect(list.map((template) => template.name)).toEqual(["手办", "游戏", "电影", "唱片"]);
  });
});

describe("把一个模板放进清单", () => {
  it("不在里面的加进去，已经在里面的换成它，都按名字排好", () => {
    const music = info("music", "唱片", true);
    const figure = info("t-figure", "手办");
    expect(withTemplate([music], figure).map((template) => template.id)).toEqual(["music", "t-figure"]);
    const renamed = { ...figure, name: "公仔" };
    expect(withTemplate([music, figure], renamed)).toEqual([music, renamed]);
    // 新加的也按名字排进去
    expect(withTemplate([figure], info("t-film", "电影")).map((template) => template.id)).toEqual([
      "t-film",
      "t-figure",
    ]);
  });
});

describe("由模板信息算出实际用的字段", () => {
  it("没有模板就没有字段", () => {
    expect(templateOf(undefined)).toBeUndefined();
    expect(templateOf(null)).toBeUndefined();
  });

  it("预制的模板：字段来自代码里那一份，往上加的跟在后面", () => {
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

  it("封面栏位的形状：空间挑了的带着，没挑的（null）不带", () => {
    expect(templateOf(info("t", "画册"))?.slot).toBeUndefined();
    expect(templateOf({ ...info("t", "画册"), slot: 0.7 })?.slot).toBe(0.7);
    // 预制的定死了：空间存了别的也不看
    expect(templateOf({ ...info("book", "书籍", true), slot: 1 })?.slot).toBe(BUILT_IN.book.slot);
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
  it("只有藏品层，藏品层一个自带的字段都没有", () => {
    expect(FREE_TEMPLATE.hasEdition).toBe(false);
    expect(FREE_TEMPLATE.work).toEqual([]);
    expect(FREE_TEMPLATE.edition).toEqual([]);
    expect(FREE_TEMPLATE.item).toEqual([]);
    expect(FREE_TEMPLATE.suggestedTags).toEqual([]);
  });
});
