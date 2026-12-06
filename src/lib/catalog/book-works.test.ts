import { describe, expect, it } from "vitest";
import { bookAuthorOf, type BookEditionAuthor } from "./book-works.ts";

const edition = (subjectId: string, author: string | null, votes: number | null): BookEditionAuthor => ({
  subjectId,
  author,
  votes,
});

describe("书的作者的写法跟着评价人数最多的那个版本", () => {
  it("只有一个版本的就是它的作者；评价人数多的版本的写法算，换了排头的写法跟着换", () => {
    expect(bookAuthorOf([edition("1", "[英] 阿加莎·克里斯蒂", 3000)])).toBe("[英] 阿加莎·克里斯蒂");
    expect(
      bookAuthorOf([edition("1", "阿加莎·克里斯蒂", 3000), edition("2", "[英] 阿加莎·克里斯蒂", 50_000)]),
    ).toBe("[英] 阿加莎·克里斯蒂");
    expect(
      bookAuthorOf([edition("1", "阿加莎·克里斯蒂", 3000), edition("2", "[英] 阿加莎·克里斯蒂", 1000)]),
    ).toBe("阿加莎·克里斯蒂");
  });

  it("排头那个版本的页面上没写作者的，往后找写了的", () => {
    expect(bookAuthorOf([edition("1", null, 9000), edition("2", "夏丏尊、叶圣陶", 800), edition("3", "别人", 100)])).toBe(
      "夏丏尊、叶圣陶",
    );
  });

  it("评价人数一样多、或者都没有评价人数时，编号小的在前（编号是按字面比的，10 排在 2 前头）", () => {
    expect(bookAuthorOf([edition("3", "乙", 500), edition("20", "甲", 500)])).toBe("甲");
    expect(bookAuthorOf([edition("2", "乙", null), edition("10", "甲", null)])).toBe("甲");
  });

  it("一个写了作者的都没有，或者名下一个版本都没有：是 null，作品上原来的不动", () => {
    expect(bookAuthorOf([edition("1", null, 9000)])).toBeNull();
    expect(bookAuthorOf([])).toBeNull();
  });
});
