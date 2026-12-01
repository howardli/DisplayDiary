import { describe, expect, it } from "vitest";
import { parseDoubanLink } from "./douban-link.ts";

const book = { ok: true, link: { kind: "book", subjectId: "2567618" } } as const;
const music = { ok: true, link: { kind: "music", subjectId: "1406522" } } as const;

describe("认出贴过来的豆瓣链接", () => {
  it("书和唱片的条目页，带着别的参数也算", () => {
    expect(parseDoubanLink("https://book.douban.com/subject/2567618/")).toEqual(book);
    expect(parseDoubanLink("http://book.douban.com/subject/2567618/?icn=index-lt-recent-subject")).toEqual(book);
    expect(parseDoubanLink("https://book.douban.com/subject/2567618/reviews")).toEqual(book);
    expect(parseDoubanLink("https://music.douban.com/subject/1406522/")).toEqual(music);
    expect(parseDoubanLink("https://music.douban.com/subject/1406522/?from=subject-page")).toEqual(music);
  });

  it("手机网页和从应用里复制出来的地址也认", () => {
    expect(parseDoubanLink("https://m.douban.com/book/subject/2567618/")).toEqual(book);
    expect(parseDoubanLink("https://m.douban.com/music/subject/1406522/")).toEqual(music);
    expect(
      parseDoubanLink("https://www.douban.com/doubanapp/dispatch?uri=/book/2567618/&copy=1&isCopyStatus=1"),
    ).toEqual(book);
    expect(parseDoubanLink("https://www.douban.com/doubanapp/dispatch?uri=/music/subject/1406522/")).toEqual(
      music,
    );
  });

  it("书的 ISBN 地址也认，交给按 ISBN 查书的那条路；带分隔符的去掉", () => {
    expect(parseDoubanLink("https://book.douban.com/isbn/9787536692930/")).toEqual({
      ok: true,
      link: { kind: "book", isbn: "9787536692930" },
    });
    expect(parseDoubanLink("https://book.douban.com/isbn/978-7-5366-9293-0/")).toEqual({
      ok: true,
      link: { kind: "book", isbn: "9787536692930" },
    });
    expect(parseDoubanLink("https://book.douban.com/isbn/7536692935/")).toEqual({
      ok: true,
      link: { kind: "book", isbn: "7536692935" },
    });
  });

  it("前后带着别的字、没有 https、大小写不一、末尾粘着标点，都认", () => {
    expect(parseDoubanLink("  https://book.douban.com/subject/2567618/\n")).toEqual(book);
    expect(parseDoubanLink("三体 (豆瓣) https://book.douban.com/subject/2567618/")).toEqual(book);
    expect(parseDoubanLink("book.douban.com/subject/2567618/")).toEqual(book);
    expect(parseDoubanLink("HTTPS://BOOK.DOUBAN.COM/subject/2567618/")).toEqual(book);
    expect(parseDoubanLink("https://music.douban.com/subject/1406522/。")).toEqual(music);
    expect(parseDoubanLink("（https://music.douban.com/subject/1406522/）")).toEqual(music);
  });

  it("是豆瓣的地址，但不是书或唱片的条目页", () => {
    for (const text of [
      "https://movie.douban.com/subject/1292052/",
      "https://www.douban.com/doulist/1260473/",
      "https://book.douban.com/tag/小说",
      "https://book.douban.com/people/12345/",
      "https://search.douban.com/book/subject_search?search_text=三体",
      "https://book.douban.com/",
      "https://www.douban.com/doubanapp/dispatch?uri=/subject/2567618/",
      "https://www.douban.com/doubanapp/dispatch",
    ]) {
      expect(parseDoubanLink(text), text).toEqual({ ok: false, reason: "unsupported" });
    }
  });

  it("不是豆瓣的地址就当成普通的搜索词", () => {
    for (const text of [
      "三体",
      "刘慈欣 三体",
      "",
      "https://example.com/book/subject/2567618/",
      "https://notdouban.com/subject/2567618/",
      "notdouban.com/subject/2567618/",
    ]) {
      expect(parseDoubanLink(text), text).toEqual({ ok: false, reason: "not_douban" });
    }
  });
});
