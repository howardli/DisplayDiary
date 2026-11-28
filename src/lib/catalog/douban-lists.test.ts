import { describe, expect, it } from "vitest";
import {
  DOULIST_PAGE_SIZE,
  doulistPageUrl,
  keepMostRated,
  parseDoulistPage,
  parseDoulistTotal,
  passesThreshold,
  subjectIdFromAnyUrl,
} from "./douban-lists.ts";

// 从真实的书单上裁下来的片段，只留了解析要用的部分。

const bookItem = (id: string, title: string, facts: string[], rating: string, votes: string) => `
<div id="${id}" class="doulist-item">
  <div class="mod">
    <div class="bd doulist-subject">
      <div class="post">
        <a href="https://book.douban.com/subject/${id}/" target="_blank">
        <img src="https://img2.doubanio.com/view/subject/l/public/s${id}.jpg">
        </a>
      </div>
      <div class="title">
        <a href="https://book.douban.com/subject/${id}/" target="_blank">${title}</a>
      </div>
      <div class="rating">
        <span class="allstar45"></span>
        <span class="rating_nums">${rating}</span>
        <span>(${votes}人评价)</span>
      </div>
      <div class="abstract">
        ${facts.join("\n        <br>\n        ")}
      </div>
    </div>
  </div>
</div>`;

const plague = bookItem(
  "24257229",
  "鼠疫",
  ["作者: [法] 阿尔贝·加缪", "出版社: 上海译文出版社", "出版时间: 2013-8"],
  "9.1",
  "98332",
);

describe("解析书单", () => {
  it("每一条都能读出编号、书名、封面、评分、评价人数和说明的几行", () => {
    expect(parseDoulistPage(plague)).toEqual([
      {
        subjectId: "24257229",
        title: "鼠疫",
        coverUrl: "https://img2.doubanio.com/view/subject/l/public/s24257229.jpg",
        rating: 9.1,
        votes: 98332,
        facts: { 作者: "[法] 阿尔贝·加缪", 出版社: "上海译文出版社", 出版时间: "2013-8" },
      },
    ]);
  });

  it("还没有人评价的条目，评分和评价人数是空的", () => {
    const [item] = parseDoulistPage(
      bookItem("1", "新书", ["作者: 某人", "出版时间: 2026"], "", ""),
    );

    expect(item).toMatchObject({ title: "新书", rating: null, votes: null });
  });

  it("页面被拦截或者什么都没有时返回空数组", () => {
    expect(parseDoulistPage("<html><body>检测到有异常请求</body></html>")).toEqual([]);
  });

  it("一页 25 条，翻页地址从第几条开始算；清单一共多少条从页面上读", () => {
    expect(DOULIST_PAGE_SIZE).toBe(25);
    expect(doulistPageUrl("45097500", 50)).toBe(
      "https://www.douban.com/doulist/45097500/?start=50&sort=seq&playable=0&sub_type=",
    );
    const page = `<div id="content"><h1>豆瓣 9 分以上书籍（5000+人评价）</h1>
      <div class="doulist-filter"><div class="fleft">全部 (648)</div></div>${plague}</div>`;
    expect(parseDoulistTotal(page)).toBe(648);
    expect(parseDoulistTotal(plague)).toBeNull();
  });

  it("条目编号也从豆瓣的跳转链接里认得出来", () => {
    expect(
      subjectIdFromAnyUrl(
        "https://www.douban.com/link2/?url=https%3A%2F%2Fbook.douban.com%2Fsubject%2F4913064%2F",
      ),
    ).toBe("4913064");
    expect(subjectIdFromAnyUrl("https://book.douban.com/subject/4913064/")).toBe("4913064");
    expect(subjectIdFromAnyUrl("https://example.com/none")).toBeNull();
    expect(subjectIdFromAnyUrl(null)).toBeNull();
  });
});

describe("从清单里挑要导的", () => {
  it("同名的几条只留评价人数最多的那个", () => {
    const items = parseDoulistPage(
      bookItem("1", "活着", [], "9.3", "5000") +
        bookItem("2", "活着", [], "9.4", "930000") +
        bookItem("3", "许三观卖血记", [], "9.1", "80000") +
        bookItem("4", "活 着。", [], "9.0", "200"),
    );

    expect(keepMostRated(items).map((item) => item.subjectId)).toEqual(["2", "3"]);
  });

  it("评分和评价人数都够得上门槛的才要；门槛没给就都要", () => {
    const threshold = { minRating: 9, minVotes: 5000 };

    expect(passesThreshold({ rating: 9, votes: 5000 }, threshold)).toBe(true);
    expect(passesThreshold({ rating: 8.9, votes: 930000 }, threshold)).toBe(false);
    expect(passesThreshold({ rating: 9.5, votes: 4999 }, threshold)).toBe(false);
    expect(passesThreshold({ rating: null, votes: null }, threshold)).toBe(false);
    expect(passesThreshold({ rating: null, votes: null }, {})).toBe(true);
  });
});
