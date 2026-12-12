import { describe, expect, it } from "vitest";
import { SLOT } from "../images/layout.ts";
import { BUILT_IN_TEMPLATE_IDS } from "../templates/built-in.ts";
import { TemplateSet, type TemplateInfo } from "../templates/model.ts";
import { toCard, type CardRow } from "./card-view.ts";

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
    expect(book.subtitle).toBe("重庆出版社");
  });

  it("自由添加（没有模板）时用默认栏位比例、不带角标和副标题", () => {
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
    expect(free.subtitle).toBe("");
  });
});
