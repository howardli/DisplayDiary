import { describe, expect, it } from "vitest";
import type { TemplateInfo } from "../templates/model.ts";
import { TemplateSet } from "../templates/model.ts";
import { BUILT_IN_TEMPLATE_IDS } from "../templates/built-in.ts";
import { buildUrl, changeUrl, firstParam, isFiltered, parseFilters, type SearchParams } from "./filters.ts";

// 这个空间能用的：自带的三个类别各用自己的模板，另有一个自己建的、不区分形态的“手办”
const info = (id: string): TemplateInfo => ({ id, name: id, builtIn: true, hasFormat: true, fields: [], suggestedTags: [] });
const figure: TemplateInfo = { id: "figure", name: "手办", builtIn: false, hasFormat: false, fields: [], suggestedTags: [] };
const templates = new TemplateSet([...BUILT_IN_TEMPLATE_IDS.map(info), figure]);
const categories = [...BUILT_IN_TEMPLATE_IDS.map((id) => ({ id, templateId: id })), { id: "figure", templateId: "figure" }];
const parse = (params: SearchParams) => parseFilters(params, categories, templates);

describe("firstParam", () => {
  it("同名给了几个时取第一个", () => {
    expect(firstParam(["a", "b"])).toBe("a");
    expect(firstParam("a")).toBe("a");
    expect(firstParam(undefined)).toBeUndefined();
  });
});

describe("从网址上读出筛选条件", () => {
  it("什么都没给：什么都不筛，按最近录入排，第一页", () => {
    expect(parse({})).toEqual({
      q: undefined,
      category: undefined,
      template: undefined,
      tag: undefined,
      format: undefined,
      attributes: [],
      sort: "recent",
      page: 1,
    });
    expect(isFiltered(parse({}))).toBe(false);
  });

  it("搜索词去掉首尾的空白，最多留 100 个字，只有空白等于没搜", () => {
    expect(parse({ q: "  三体  " }).q).toBe("三体");
    expect(parse({ q: "字".repeat(150) }).q).toHaveLength(100);
    expect(parse({ q: "   " }).q).toBeUndefined();
  });

  it("类别只认这个空间能用的，选中的类别连它用的模板一起给出来", () => {
    const game = parse({ category: "game" });
    expect(game.category).toBe("game");
    expect(game.template).toBe(templates.def("game"));
    expect(parse({ category: ["book", "game"] }).category).toBe("book");
    const unknown = parse({ category: "nope" });
    expect(unknown.category).toBeUndefined();
    expect(unknown.template).toBeUndefined();
  });

  it("形态只认实体和数字两种，选了不区分形态的类别时忽略", () => {
    expect(parse({ format: "digital" }).format).toBe("digital");
    expect(parse({ category: "game", format: "digital" }).format).toBe("digital");
    expect(parse({ format: "tape" }).format).toBeUndefined();
    expect(parse({ category: "figure", format: "digital" }).format).toBeUndefined();
  });

  it("排序不认识的按最近录入；页码只认比 1 大的整数，最大到 1000", () => {
    expect(parse({ sort: "title" }).sort).toBe("title");
    expect(parse({ sort: "random" }).sort).toBe("recent");
    expect(parse({ page: "0" }).page).toBe(1);
    expect(parse({ page: "1" }).page).toBe(1);
    expect(parse({ page: "2" }).page).toBe(2);
    expect(parse({ page: "3.5" }).page).toBe(1);
    expect(parse({ page: "abc" }).page).toBe(1);
    expect(parse({ page: "5000" }).page).toBe(1000);
    // 只选了排序、翻到了别的页，不算在筛选
    expect(isFiltered(parse({ sort: "title", page: "3" as never }))).toBe(false);
  });

  it("模板里的字段怎么筛：只认选中的类别里能筛的字段，写成“层.字段名”", () => {
    const game = parse({ category: "game", "edition.platform": "switch", "work.developer": "Nintendo" });
    // 平台能筛；开发商不能筛，忽略
    expect(game.attributes).toEqual([{ layer: "edition", key: "platform", value: "switch" }]);
    expect(isFiltered(game)).toBe(true);
  });

  it("没选类别、字段不认识、值是空的，都不算", () => {
    expect(parse({ "edition.platform": "switch" }).attributes).toEqual([]);
    expect(parse({ category: "game", "edition.nope": "x" }).attributes).toEqual([]);
    expect(parse({ category: "game", "edition.platform": "" }).attributes).toEqual([]);
    expect(parse({ category: "game", "work.nope": "x" }).attributes).toEqual([]);
  });

  it("同名给了几个取第一个；值最多留 100 个字；按作品、版本、藏品的顺序排", () => {
    const parsed = parse({
      category: "music",
      "edition.mediaFormat": ["cd", "lp"],
      "edition.region": "字".repeat(150),
      "work.albumType": "专辑",
    });
    expect(parsed.attributes).toEqual([
      { layer: "work", key: "albumType", value: "专辑" },
      { layer: "edition", key: "mediaFormat", value: "cd" },
      { layer: "edition", key: "region", value: "字".repeat(100) },
    ]);
  });

  it("标签去掉开头的 #、收拾空白；只剩一个 # 等于没选", () => {
    expect(parse({ tag: "#  新  手 " }).tag).toBe("新 手");
    expect(parse({ tag: "#" }).tag).toBeUndefined();
    expect(isFiltered(parse({ tag: "新手" }))).toBe(true);
  });
});

describe("把筛选条件拼回网址", () => {
  it("空值不写，第一页不写页码，几张同名参数挨个写", () => {
    expect(buildUrl("/shelf", { q: "a b", page: 1, tag: "", sort: undefined })).toBe("/shelf?q=a+b");
    expect(buildUrl("/shelf", { page: 3 })).toBe("/shelf?page=3");
    expect(buildUrl("/shelf", { tag: ["x", "y"] })).toBe("/shelf?tag=x&tag=y");
    expect(buildUrl("/shelf", { q: null as never })).toBe("/shelf");
  });

  it("什么都没有时光是路径；路径空着就是首页", () => {
    expect(buildUrl("/shelf", {})).toBe("/shelf");
    expect(buildUrl("", {})).toBe("/");
  });

  it("改条件：改了的换掉（挪到最后），写 null 的删掉，没提的留着", () => {
    expect(changeUrl("/shelf", { q: "a", tag: "x" }, { q: "b", page: null })).toBe("/shelf?tag=x&q=b");
    expect(changeUrl("/shelf", { q: "a", tag: "x" }, { tag: null, sort: "title" })).toBe("/shelf?q=a&sort=title");
    expect(changeUrl("", {}, { page: 2 })).toBe("/?page=2");
  });

  it("换了类别：原来类别字段的筛选一起去掉", () => {
    const now: SearchParams = { q: "z", category: "game", "edition.platform": "switch", "work.series": "zelda" };
    expect(changeUrl("/shelf", now, { category: "book" }, { dropAttributeFilters: true })).toBe(
      "/shelf?q=z&category=book",
    );
    // 不说要一起去掉，就都留着
    expect(changeUrl("/shelf", now, { category: "book" })).toBe(
      "/shelf?q=z&edition.platform=switch&work.series=zelda&category=book",
    );
  });
});
