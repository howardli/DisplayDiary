import { describe, expect, it } from "vitest";
import {
  BUILT_IN_CATEGORY_IDS,
  categoryChangeError,
  isBuiltInCategory,
  isStandardCategory,
  sortCategories,
  templateOf,
  type CategoryInfo,
} from "./model";

const info = (id: string, template: CategoryInfo["template"], name = id): CategoryInfo => ({
  id,
  name,
  template,
  hidden: false,
});

describe("内置的类别", () => {
  it("书、唱片、游戏在前，自由添加在最后，编号就是字段模板的名字", () => {
    expect(BUILT_IN_CATEGORY_IDS).toEqual(["book", "music", "game", "other"]);
  });

  it("只有这三个是内置的，自己建的随机编号不算", () => {
    for (const id of ["book", "music", "game", "other"]) expect(isBuiltInCategory(id)).toBe(true);
    expect(isBuiltInCategory("3f2a1b0c-0000-4000-8000-000000000000")).toBe(false);
  });
});

describe("类别和字段模板", () => {
  it("按类别找到它用的字段模板", () => {
    // 自己建的类别借标品的字段
    const album = info("c1", "book", "画册");
    expect(templateOf(album)?.id).toBe("book");
    expect(templateOf(undefined)).toBeUndefined();
    expect(templateOf({ template: "没有这个模板" })).toBeUndefined();
  });

  it("标品是有作品和版本两层的类别，自由添加不是", () => {
    expect(isStandardCategory(info("book", "book"))).toBe(true);
    expect(isStandardCategory(info("c1", "music", "黑胶"))).toBe(true);
    expect(isStandardCategory(info("other", "other"))).toBe(false);
    expect(isStandardCategory(undefined)).toBe(false);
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
  const free = info("other", "other", "其他");

  it("自由添加的可以随意改成标品", () => {
    expect(categoryChangeError(free, book, false)).toBeNull();
    expect(categoryChangeError(free, music, false)).toBeNull();
  });

  it("字段相同的类别之间可以互换", () => {
    expect(categoryChangeError(book, album, true)).toBeNull();
    expect(categoryChangeError(album, book, true)).toBeNull();
  });

  it("记了作品和版本的标品不能换成字段不同的类别，也不能改回自由添加", () => {
    expect(categoryChangeError(book, music, true)).toContain("丢掉");
    expect(categoryChangeError(book, free, true)).toContain("丢掉");
    expect(categoryChangeError(book, free, true)).toContain("书籍");
  });

  it("没记作品和版本的时候不受限制", () => {
    expect(categoryChangeError(book, music, false)).toBeNull();
  });

  it("同一个类别、认不出原来的类别而没记作品版本的，都不拦", () => {
    expect(categoryChangeError(book, book, true)).toBeNull();
    expect(categoryChangeError(undefined, music, false)).toBeNull();
  });

  it("记了作品和版本，却认不出原来是什么类别的，按会丢处理", () => {
    expect(categoryChangeError(undefined, free, true)).toContain("不能换");
  });
});
