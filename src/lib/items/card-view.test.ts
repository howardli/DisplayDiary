import { describe, expect, it } from "vitest";
import { SLOT } from "../images/layout.ts";
import { BUILT_IN_TEMPLATE_IDS } from "../templates/built-in.ts";
import { TemplateSet, type TemplateInfo } from "../templates/model.ts";
import { cardCaption, toCard, type CardRow } from "./card-view.ts";

const builtIns: TemplateInfo[] = BUILT_IN_TEMPLATE_IDS.map((id) => ({
  id,
  name: id,
  builtIn: true,
  hasFormat: true,
  fields: [],
  suggestedTags: [],
}));
const templates = new TemplateSet(builtIns);

const baseRow = (overrides: Partial<CardRow> = {}): CardRow => ({
  id: "item-1",
  title: "Grand Theft Auto V",
  category: "game",
  categoryTemplateId: "game",
  lostAt: null,
  shared: false,
  areaId: "box-1",
  editionAttributes: { platform: "PS5", format: "physical" },
  workAttributes: { developer: "Rockstar North" },
  workChineseName: null,
  workAliases: null,
  cover: null,
  photoCount: 0,
  ...overrides,
});

describe("toCard", () => {
  it("有中文名时只留 1 个别名，没有中文名时留 2 个别名", () => {
    const withChinese = toCard(
      baseRow({ workChineseName: "侠盗猎车手5", workAliases: ["GTA5", "GTA V", "给他爱5"] }),
      templates,
    );
    expect(withChinese.chineseName).toBe("侠盗猎车手5");
    expect(withChinese.aliases).toEqual(["GTA5"]);

    const withoutChinese = toCard(
      baseRow({ workChineseName: null, workAliases: ["GTA5", "GTA V", "给他爱5"] }),
      templates,
    );
    expect(withoutChinese.chineseName).toBeNull();
    expect(withoutChinese.aliases).toEqual(["GTA5", "GTA V"]);
  });

  it("按类别所用的模板算出栏位比例、角标和副标题", () => {
    const book = toCard(
      baseRow({
        title: "三体",
        category: "book",
        categoryTemplateId: "book",
        editionAttributes: { binding: "精装", publisher: "重庆出版社" },
        workAttributes: { author: ["刘慈欣"] },
      }),
      templates,
    );
    expect(book.slot).toBe(SLOT.book);
    expect(book.badges).toEqual(["精装"]);
    // 署名在副标题的前面：先看到谁写的
    expect(book.byline).toBe("刘慈欣");
    expect(book.subtitle).toBe("重庆出版社");
  });

  it("署名按类别所用的模板取：游戏是开发商；没填时是空串", () => {
    expect(toCard(baseRow(), templates).byline).toBe("Rockstar North");
    expect(toCard(baseRow({ workAttributes: {} }), templates).byline).toBe("");
    // 模板有点名署名的字段，但字段上没有这个取值
    expect(toCard(baseRow({ workAttributes: { series: "GTA" } }), templates).byline).toBe("");
  });

  it("自由添加（没有模板）时用默认栏位比例、不带角标、署名和副标题", () => {
    const free = toCard(
      baseRow({
        category: "other",
        categoryTemplateId: null,
        editionAttributes: null,
        workAttributes: null,
      }),
      templates,
    );
    expect(free.slot).toBe(SLOT.default);
    expect(free.badges).toEqual([]);
    expect(free.byline).toBe("");
    expect(free.subtitle).toBe("");
  });
});

describe("cardCaption：卡片标题下那一行怎么写", () => {
  const book = (
    work: Record<string, unknown> | null,
    edition: Record<string, unknown> | null,
  ) =>
    toCard(
      baseRow({
        category: "book",
        categoryTemplateId: "book",
        workAttributes: work,
        editionAttributes: edition,
      }),
      templates,
    );

  it("有署名时先写署名；副标题是跟在后面、只在平板和电脑上显示的那一段", () => {
    expect(cardCaption(book({ author: "刘慈欣" }, { publisher: "重庆出版社" }))).toEqual({
      text: "刘慈欣",
      wideTail: "重庆出版社",
    });
    // 版本上什么都没填：后面那一段就是空的
    expect(cardCaption(book({ author: "刘慈欣" }, {}))).toEqual({ text: "刘慈欣", wideTail: "" });
  });

  it("标题是外文原名时，中文名和别名排在署名前面", () => {
    const card = book({ author: "弗兰克·赫伯特" }, { publisher: "江苏凤凰文艺出版社" });
    expect(cardCaption({ ...card, chineseName: "沙丘", aliases: ["Dune"] })).toEqual({
      text: "沙丘 / Dune · 弗兰克·赫伯特",
      wideTail: "江苏凤凰文艺出版社",
    });
  });

  it("没有署名（没填作者，或者模板没有署名）时，副标题接在中文名后面，哪儿都显示", () => {
    expect(cardCaption(book({}, { publisher: "重庆出版社" }))).toEqual({
      text: "重庆出版社",
      wideTail: "",
    });
    const free = toCard(
      baseRow({
        category: "other",
        categoryTemplateId: null,
        workAttributes: null,
        editionAttributes: null,
        workChineseName: "沙丘",
        workAliases: ["Dune"],
      }),
      templates,
    );
    expect(cardCaption(free)).toEqual({ text: "沙丘 / Dune", wideTail: "" });
  });

  it("什么都没有时两段都是空的", () => {
    expect(cardCaption(book(null, null))).toEqual({ text: "", wideTail: "" });
  });
});
