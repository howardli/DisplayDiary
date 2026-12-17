import { describe, expect, it } from "vitest";
import type { ItemDetail } from "@/lib/items/types";
import { builtInTemplate } from "@/lib/templates/built-in";
import { commonRows, labelOf, layerRows } from "./fact-rows";

const time = new Date(0);
const makeDetail = (overrides: Partial<ItemDetail> = {}): ItemDetail => ({
  item: {
    id: "item-1",
    spaceId: "space",
    category: "book",
    title: "三体",
    editionId: "ed-1",
    attributes: { format: "physical" },
    areaId: null,
    position: 0,
    acquiredAt: "2024-05",
    lostAt: null,
    notes: "初版精装",
    parentItemId: null,
    createdAt: time,
    updatedAt: time,
  },
  category: { id: "book", name: "书籍", templateId: "book", hidden: false, preset: true },
  edition: {
    id: "ed-1",
    workId: "work-1",
    ownerSpaceId: null,
    attributes: { publisher: "重庆出版社", binding: "hardcover" },
    createdAt: time,
    updatedAt: time,
  },
  work: {
    id: "work-1",
    ownerSpaceId: null,
    title: "三体",
    templateId: "book",
    attributes: { author: "刘慈欣" },
    chineseName: null,
    aliases: [],
    aliasesCheckedAt: null,
    popularity: null,
    createdAt: time,
    updatedAt: time,
  },
  mergeCandidates: [],
  photos: [],
  tags: [],
  editionCover: null,
  workCover: null,
  area: null,
  areaPath: [],
  outgoing: [],
  incoming: [],
  editionUseCount: 1,
  ...overrides,
});

describe("详情页资料行（fact-rows）", () => {
  const book = builtInTemplate("book")!;

  it("按模板读取作品层、版本层和藏品层填了内容的字段，没填的跳过", () => {
    const detail = makeDetail();
    expect(layerRows(detail, "work", book)).toEqual([["作者", "刘慈欣"]]);
    expect(layerRows(detail, "edition", book)).toEqual([
      ["出版社", "重庆出版社"],
      ["装帧", "精装"],
    ]);
    expect(layerRows(detail, "item", book)).toEqual([["形态", "实体"]]);
  });

  it("通用字段只列出填过的入手日期、失去日期和备注", () => {
    expect(commonRows(makeDetail())).toEqual([
      ["入手日期", "2024-05"],
      ["备注", "初版精装"],
    ]);
  });

  it("按方向返回作品关系名称，不认识的类型兜底为“相关”", () => {
    expect(labelOf("remake_of", "label")).toBe("原作");
    expect(labelOf("remake_of", "inverseLabel")).toBe("重制版");
    expect(labelOf("unknown_rel", "label")).toBe("相关");
  });
});
