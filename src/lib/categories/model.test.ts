import { describe, expect, it } from "vitest";
import {
  categoryChangeError,
  categoryForTemplate,
  isFreeCategory,
  sortCategories,
  type CategoryInfo,
} from "./model.ts";

// 自己建的类别。预制的（书籍、唱片、游戏、其他）只是 preset 不一样：它由数据库那一行归不归这个空间定（见 queries.ts 的 toInfo），
// 改名、删除拦不拦只看它，不看编号
const info = (id: string, templateId: string | null, name = id): CategoryInfo => ({
  id,
  name,
  templateId,
  hidden: false,
  preset: false,
});

describe("类别和模板", () => {
  it("自由添加没有模板；没有类别也算自由添加", () => {
    expect(isFreeCategory(info("other", null, "其他"))).toBe(true);
    expect(isFreeCategory(info("c1", "book", "画册"))).toBe(false);
    expect(isFreeCategory(info("c9", "3f2a1b0c-0000-4000-8000-000000000000", "手办"))).toBe(false);
    expect(isFreeCategory(undefined)).toBe(true);
  });

  it("按模板找它那个类别：一个类别一个模板，藏起来了也还是它；没有就找不到", () => {
    const book = info("book", "book", "书籍");
    const figure: CategoryInfo = { ...info("c9", "t-figure", "手办"), hidden: true };
    expect(categoryForTemplate([book, figure], "book")?.id).toBe("book");
    expect(categoryForTemplate([book, figure], "t-figure")?.id).toBe("c9");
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
  const music = info("music", "music", "唱片");
  const free = info("other", null, "其他");
  const figure = info("c9", "t-figure", "手办");

  it("自由添加的可以随意改成别的类别", () => {
    expect(categoryChangeError(free, book, false)).toBeNull();
    expect(categoryChangeError(free, music, false)).toBeNull();
    expect(categoryChangeError(free, figure, false)).toBeNull();
  });

  // 一个类别一个模板：记了作品和版本的，换到哪个别的类别都对不上
  it("记了作品和版本的，不能换成别的类别，也不能改回自由添加", () => {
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
