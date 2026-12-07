import { describe, expect, it } from "vitest";
import { parseLayer } from "../../templates/validation.ts";
import {
  normalizeBinding,
  normalizeIsbn,
  parseListPage,
  publishDateOf,
  parseSubjectPage,
  toBookAttributes,
  toLargeCover,
  type DoubanBook,
} from "./book.ts";
import { normalizeKey } from "../../works/title-keys.ts";
import { BUILT_IN } from "../../templates/built-in.ts";
import { FORMAT_LABELS } from "../../templates/definition.ts";

// 从真实的榜单页和条目页上裁下来的片段，只留了解析要用的部分。

const top250Row = (id: string, title: string, info: string) => `
<table width="100%">
  <tbody><tr class="item">
    <td width="100" valign="top">
      <a class="nbg" href="https://book.douban.com/subject/${id}/" onclick="moreurl(this,{i:'0'})">
        <img src="https://img3.doubanio.com/view/subject/s/public/s1070959.jpg" width="90">
      </a>
    </td>
    <td valign="top">
      <div class="pl2">
        <a href="https://book.douban.com/subject/${id}/" onclick="&quot;moreurl(this,{i:'0'})&quot;" title="${title}">
          ${title}
        </a>
        &nbsp;
      </div>
      <p class="pl">${info}</p>
      <div class="star clearfix">
        <span class="allstar50"></span>
        <span class="rating_nums">9.7</span>
        <span class="pl">(
          472085人评价
        )</span>
      </div>
    </td>
  </tr></tbody>
</table>`;

const tagItem = (id: string, title: string) => `
<li class="subject-item">
  <div class="pic">
    <a class="nbg" href="https://book.douban.com/subject/${id}/">
      <img src="https://img3.doubanio.com/view/subject/s/public/s35466757.jpg" width="90">
    </a>
  </div>
  <div class="info">
    <h2><a href="https://book.douban.com/subject/${id}/" title="${title}">${title}</a></h2>
    <div class="pub">马伯庸 / 民主与建设出版社 / 2026-4 / 118.00元</div>
  </div>
</li>`;

const subjectPage = (
  infoHtml: string,
  options: { main?: string; sub?: string; cover?: string; unrated?: boolean } = {},
) => `
<html><head>
  <meta property="og:title" content="${options.main ?? "三体"}">
  <meta property="og:image" content="${options.cover ?? "https://img3.doubanio.com/view/subject/l/public/s34863232.jpg"}">
</head><body>
  <div id="wrapper">
    <h1>
      <span property="v:itemreviewed">${options.main ?? "三体"}</span>
      ${options.sub ? `<span class="sub">${options.sub}</span>` : ""}
      <div class="clear"></div>
    </h1>
    <div id="mainpic">
      <a class="nbg" href="https://img3.doubanio.com/view/subject/l/public/s34863232.jpg" title="封面">
        <img src="https://img3.doubanio.com/view/subject/s/public/s34863232.jpg" rel="v:photo">
      </a>
    </div>
    <div id="info" class="">
      ${infoHtml}
    </div>
    ${
      options.unrated
        ? ""
        : `<div><strong class="ll rating_num " property="v:average"> 9.5 </strong></div>
    <div><span property="v:votes">49</span>人评价</div>`
    }
  </div>
</body></html>`;

describe("解析榜单页", () => {
  it("Top 250 的每一行都能读出编号、书名和大图地址", () => {
    const html =
      top250Row("1007305", "红楼梦", "(清)曹雪芹 / 人民文学出版社 / 1982-3 / 59.70元") +
      top250Row("4913064", "活着", "余华 / 作家出版社 / 2012-8 / 28.00元");

    expect(parseListPage(html)).toEqual([
      {
        subjectId: "1007305",
        title: "红楼梦",
        coverUrl: "https://img3.doubanio.com/view/subject/l/public/s1070959.jpg",
      },
      {
        subjectId: "4913064",
        title: "活着",
        coverUrl: "https://img3.doubanio.com/view/subject/l/public/s1070959.jpg",
      },
    ]);
  });

  it("标签页的条目也能读出来", () => {
    const html = tagItem("38370177", "秦二世必须死") + tagItem("36457094", "明亮的夜晚");

    expect(parseListPage(html).map((item) => [item.subjectId, item.title])).toEqual([
      ["38370177", "秦二世必须死"],
      ["36457094", "明亮的夜晚"],
    ]);
  });

  it("页面被拦截或什么都没有时返回空数组", () => {
    expect(parseListPage("<html><body>检测到有异常请求</body></html>")).toEqual([]);
  });

  it("榜单上的小图换成大图的地址", () => {
    expect(toLargeCover("https://img9.doubanio.com/view/subject/s/public/s29101586.jpg")).toBe(
      "https://img9.doubanio.com/view/subject/l/public/s29101586.jpg",
    );
    expect(toLargeCover(null)).toBeNull();
    expect(toLargeCover("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
  });
});

describe("解析条目页", () => {
  const info = `
    <span>
      <span class="pl"> 作者</span>:
      <a href="/search/x">刘慈欣</a>
    </span><br>
    <span class="pl">出版社:</span>
    <a href="https://book.douban.com/press/2162">重庆出版社</a>
    <br>
    <span class="pl">出版时间:</span> 2021-1<br>
    <span class="pl">ISBN:</span> 978-7-0200-9669-5<br>
    <span class="pl">页数:</span> 300<br>
    <span class="pl">装帧:</span> 精装<br>
    <span class="pl">定价:</span> 23.00元<br>`;

  it("读出书名、作者、出版社、出版日期、ISBN、装帧、封面和评价人数；记着是从条目页上读到的", () => {
    const book = parseSubjectPage(subjectPage(info), "36892731");

    expect(book).toEqual({
      subjectId: "36892731",
      title: "三体",
      author: "刘慈欣",
      translator: null,
      publisher: "重庆出版社",
      // 页面上写的是 2021-1，整理成规范的写法
      publishDate: "2021-01",
      isbn: "9787020096695",
      binding: "hardcover",
      coverUrl: "https://img3.doubanio.com/view/subject/l/public/s34863232.jpg",
      rating: 9.5,
      votes: 49,
      fromSubject: true,
    });
  });

  it("副标题接在书名后面，多位译者合成一个", () => {
    const multi = `
      <span> <span class="pl"> 译者</span>:
        <a href="/search/a">苏农</a> / <a href="/author/1">马爱农</a> / <a href="/search/b">马爱新</a>
      </span><br>
      <span class="pl">出版社:</span> <a href="/x">人民文学出版社</a> <br>
      <span class="pl">出版年:</span> 2008-12<br>
      <span class="pl">ISBN:</span> 9787020096695<br>
      <span class="pl">原作名:</span> Harry Potter<br>`;
    const book = parseSubjectPage(subjectPage(multi, { main: "哈利·波特", sub: "全集" }), "1");

    expect(book).toMatchObject({
      title: "哈利·波特 : 全集",
      author: null,
      translator: "苏农、马爱农、马爱新",
      publisher: "人民文学出版社",
      publishDate: "2008-12",
      isbn: "9787020096695",
      binding: null,
    });
  });

  it("多位作者各占一行时也能读到", () => {
    const stacked = `
      <span class="pl"> 作者</span>:<br>
      <a href="/search/a">张三</a><br>
      <a href="/search/b">李四</a><br>
      <span class="pl"> ISBN:</span> 9787536692930<br>`;
    const book = parseSubjectPage(subjectPage(stacked), "1");

    expect(book).toMatchObject({ author: "张三、李四", isbn: "9787536692930" });
  });

  it("没有作者、没有封面、没有评分时相应的字段是空的", () => {
    const book = parseSubjectPage(
      subjectPage('<span class="pl">出版社:</span> 某出版社<br>', {
        cover: "https://example.com/none.png",
        unrated: true,
      }),
      "1",
    );

    expect(book).toMatchObject({
      author: null,
      publisher: "某出版社",
      rating: null,
      votes: null,
      coverUrl: "https://example.com/none.png",
    });
  });

  it("页面上不是一本书时返回 null", () => {
    expect(parseSubjectPage("<html><body>请登录</body></html>", "1")).toBeNull();
  });
});

describe("规范化", () => {
  it("ISBN 只留下数字和末位的 X", () => {
    expect(normalizeIsbn("978-7-0200-9669-5")).toBe("9787020096695");
    expect(normalizeIsbn(" 7-5366-9293-5 ")).toBe("7536692935");
    expect(normalizeIsbn("0-19-852663-6")).toBe("0198526636");
    expect(normalizeIsbn("不详")).toBeNull();
    expect(normalizeIsbn(null)).toBeNull();
  });

  it("出版时间整理成规范的写法，可以只到年、年月或者年月日；整理不出来的只留年份", () => {
    expect(publishDateOf("2021-1")).toBe("2021-01");
    expect(publishDateOf("2008-12")).toBe("2008-12");
    expect(publishDateOf("1993年3月")).toBe("1993-03");
    expect(publishDateOf("2010年6月1日")).toBe("2010-06-01");
    expect(publishDateOf("1999")).toBe("1999");
    // 后面还带着别的字的只留年份：取第一个像年份的四位数
    expect(publishDateOf("2004年2月第1版")).toBe("2004");
    expect(publishDateOf("暂无")).toBeNull();
    expect(publishDateOf("9780262033848")).toBeNull();
  });

  it("比较书名和作者时忽略大小写、空白和标点", () => {
    expect(normalizeKey(" The Great Gatsby ")).toBe("thegreatgatsby");
    expect(normalizeKey("三体：地球往事")).toBe("三体地球往事");
    expect(normalizeKey("J·K·罗琳")).toBe("jk罗琳");
  });
});

describe("映射成书籍类别的字段", () => {
  const base: DoubanBook = {
    subjectId: "1",
    title: "活着",
    author: "余华",
    translator: null,
    publisher: "作家出版社",
    publishDate: "2012-03",
    isbn: "9787506365437",
    binding: "paperback",
    coverUrl: null,
    rating: 9.4,
    votes: 931099,
  };

  it("作者在作品层，其余在版本层，形态是实体", () => {
    const { work, edition } = toBookAttributes(base);

    expect(work).toEqual({ author: "余华" });
    expect(edition).toEqual({
      format: "physical",
      publisher: "作家出版社",
      publishDate: "2012-03",
      isbn: "9787506365437",
      binding: "paperback",
    });
    expect(FORMAT_LABELS[edition.format as "physical"]).toBe("实体");
  });

  it("导出来的字段都能通过表单的校验", () => {
    const { work, edition } = toBookAttributes({
      ...base,
      binding: "线装",
      translator: "李四、王五",
    });

    expect(parseLayer(work, BUILT_IN.book, "work")).toEqual({ ok: true, value: work });
    expect(parseLayer(edition, BUILT_IN.book, "edition")).toEqual({
      ok: true,
      value: edition,
    });
    // 装帧允许自填，没见过的写法照原样留着
    expect(edition.binding).toBe("线装");
  });

  it("缺的字段就空着，不会编一个出来", () => {
    const { work, edition } = toBookAttributes({ ...base, author: null, isbn: null, binding: null, publishDate: null });

    expect(work).toEqual({});
    expect(edition).toEqual({ format: "physical", publisher: "作家出版社" });
  });
});

describe("装帧的写法", () => {
  // 条目页上“装帧”那一行写什么，读出来就是什么
  const binding = (line: string) =>
    parseSubjectPage(
      `<h1><span property="v:itemreviewed">书</span></h1><div id="info">装帧: ${line}<br/></div>`,
      "1",
    )?.binding;

  it("常见的写法换成模板里的五种装帧", () => {
    for (const [line, value] of [
      ["平装", "paperback"],
      ["平裝", "paperback"],
      ["Paperback", "paperback"],
      ["Mass Market Paperback", "paperback"],
      ["简裝本", "paperback"],
      ["精装", "hardcover"],
      ["精裝", "hardcover"],
      ["Hardcover", "hardcover"],
      ["精装本", "hardcover"],
      ["软精装", "hardcover"],
      ["Library Binding", "hardcover"],
      ["特装", "special"],
      ["毛边", "deckle"],
      ["限量", "limited"],
    ] as const) {
      expect(normalizeBinding(line), line).toBe(value);
      expect(binding(line), line).toBe(value);
    }
  });

  it("开本、第几次印刷、顿号后面的另一种装帧都不算；只写了开本的不是装帧", () => {
    expect(normalizeBinding("平装16开")).toBe("paperback");
    expect(normalizeBinding("精装 特32开")).toBe("hardcover");
    expect(normalizeBinding("平装、精装")).toBe("paperback");
    expect(normalizeBinding("平装+函套")).toBe("paperback");
    expect(normalizeBinding("精裝（有2024年5月2印本）")).toBe("hardcover");
    // 精装限量版还是精装
    expect(normalizeBinding("精装限量版")).toBe("hardcover");
    for (const line of ["32开", "B6", "A5", "コミック", "文庫本", "全彩印刷，烫金封面"]) {
      expect(normalizeBinding(line), line).toBeNull();
      expect(binding(line), line).toBeNull();
    }
  });

  it("盒装、套装归成这两种写法留着", () => {
    expect(normalizeBinding("盒装")).toBe("盒装");
    expect(normalizeBinding("套装")).toBe("套装");
  });
});

// 作者的写法怎么算同一个人（samePerson）在 title-keys.test.ts 里
