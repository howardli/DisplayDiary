import { describe, expect, it } from "vitest";
import {
  BUILT_IN_CATEGORY_IDS,
  categoryChangeError,
  categoryForTemplate,
  isBuiltInCategory,
  isFreeCategory,
  sortCategories,
  type CategoryInfo,
} from "./model.ts";

const info = (id: string, templateId: string | null, name = id): CategoryInfo => ({
  id,
  name,
  templateId,
  hidden: false,
});

describe("内置的类别", () => {
  it("书、唱片、游戏在前，自由添加在最后，编号就是自带模板的名字", () => {
    expect(BUILT_IN_CATEGORY_IDS).toEqual(["book", "music", "game", "other"]);
  });

  it("只有这三个和自由添加是内置的，自己建的随机编号不算", () => {
    for (const id of ["book", "music", "game", "other"]) expect(isBuiltInCategory(id)).toBe(true);
    expect(isBuiltInCategory("3f2a1b0c-0000-4000-8000-000000000000")).toBe(false);
  });
});

describe("类别和模板", () => {
  it("自由添加没有模板；没有类别也算自由添加", () => {
    expect(isFreeCategory(info("other", null, "其他"))).toBe(true);
    expect(isFreeCategory(info("c1", "book", "画册"))).toBe(false);
    expect(isFreeCategory(info("c9", "3f2a1b0c-0000-4000-8000-000000000000", "手办"))).toBe(false);
    expect(isFreeCategory(undefined)).toBe(true);
  });

  it("按模板挑一个类别：没藏起来的优先，都藏起来了就用排在前面的，没有就挑不出来", () => {
    const book = info("book", "book", "书籍");
    const album = info("c1", "book", "画册");
    const hiddenAlbum: CategoryInfo = { ...info("c2", "book", "图鉴"), hidden: true };
    // 几个类别可以共用一个模板
    expect(categoryForTemplate([book, hiddenAlbum, album], "book")?.id).toBe("book");
    expect(categoryForTemplate([hiddenAlbum, album], "book")?.id).toBe("c1");
    expect(categoryForTemplate([hiddenAlbum], "book")?.id).toBe("c2");
    expect(categoryForTemplate([book], "music")).toBeUndefined();
    expect(categoryForTemplate([], "book")).toBeUndefined();
  });

  it("排序时自由添加永远在最后", () => {
    const sorted = sortCategories([
      { id: "other", name: "其他", sortOrder: 0 },
      { id: "c9", name: "黑胶", sortOrder: 5 },
      { id: "game", name: "游戏", sortOrder: 2 },
      { id: "book", name: "书籍", sortOrder: 0 },
    ]);
    expect(sorted.map((row) => row.id)).toEqual(["book", "game", "c9", "other"]);
  });
});

describe("编辑时能不能换类别", () => {
  const book = info("book", "book", "书籍");
  const album = info("c1", "book", "画册");
  const music = info("music", "music", "唱片");
  const free = info("other", null, "其他");
  const figure = info("c9", "t-figure", "手办");

  it("自由添加的可以随意改成别的类别", () => {
    expect(categoryChangeError(free, book, false)).toBeNull();
    expect(categoryChangeError(free, music, false)).toBeNull();
    expect(categoryChangeError(free, figure, false)).toBeNull();
  });

  it("用同一个模板的类别之间可以互换", () => {
    expect(categoryChangeError(book, album, true)).toBeNull();
    expect(categoryChangeError(album, book, true)).toBeNull();
  });

  it("记了作品和版本的，不能换成用别的模板的类别，也不能改回自由添加", () => {
    expect(categoryChangeError(book, music, true)).toContain("丢掉");
    expect(categoryChangeError(book, figure, true)).toContain("丢掉");
    expect(categoryChangeError(book, free, true)).toContain("丢掉");
    expect(categoryChangeError(book, free, true)).toContain("书籍");
  });

  it("没记作品和版本的时候不受限制", () => {
    expect(categoryChangeError(book, music, false)).toBeNull();
    expect(categoryChangeError(book, figure, false)).toBeNull();
  });

  it("同一个类别、认不出原来的类别而没记作品版本的，都不拦", () => {
    expect(categoryChangeError(book, book, true)).toBeNull();
    expect(categoryChangeError(undefined, music, false)).toBeNull();
  });

  it("记了作品和版本，却认不出原来是什么类别的，按会丢处理", () => {
    expect(categoryChangeError(undefined, free, true)).toContain("不能换");
  });
});
