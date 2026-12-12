import { describe, expect, it } from "vitest";
import {
  coverFile,
  coverSize,
  infoLines,
  preferDoubanCover,
  subjectIdFromAnyUrl,
  subjectIdFromUrl,
  toLargeCover,
} from "./subject-page.ts";

describe("豆瓣条目页共用解析", () => {
  it("从条目地址或编码跳转链接里取出编号", () => {
    expect(subjectIdFromUrl("https://book.douban.com/subject/4913064/")).toBe("4913064");
    expect(
      subjectIdFromAnyUrl(
        "https://www.douban.com/link2/?url=https%3A%2F%2Fbook.douban.com%2Fsubject%2F4913064%2F",
      ),
    ).toBe("4913064");
    expect(subjectIdFromAnyUrl("https://book.douban.com/subject/4913064/")).toBe("4913064");
    expect(subjectIdFromAnyUrl("https://example.com/none")).toBeNull();
    expect(subjectIdFromAnyUrl(null)).toBeNull();
  });

  it("把小图地址换成大图，并识别同文件同尺寸的封面地址", () => {
    const small = "https://img9.doubanio.com/view/subject/s/public/s29101586.jpg";
    const large1 = "https://img9.doubanio.com/view/subject/l/public/s29101586.jpg";
    const large2 = "https://img2.doubanio.com/view/subject/l/public/s29101586.jpg";
    expect(toLargeCover(small)).toBe(large1);
    expect(toLargeCover(null)).toBeNull();
    expect(toLargeCover("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
    expect(coverSize(large1)).toBe("l");
    expect(coverFile(large1)).toBe("s29101586.jpg");
    // 换了图片服务器域名但文件和尺寸一样时，保留库里原地址不重复下载
    expect(preferDoubanCover(large1, large2)).toBe(large1);
    // 以前是小图、现在是大图，用新的大图地址替换
    expect(preferDoubanCover(small, large2)).toBe(large2);
    expect(preferDoubanCover(null, large2)).toBe(large2);
  });

  it("按 <br> 拆开 #info 里的每一行并压缩空白", () => {
    expect(infoLines("<span>作者: </span>  刘慈欣 <br>出版社: 重庆出版社<br/>")).toEqual([
      "作者: 刘慈欣",
      "出版社: 重庆出版社",
    ]);
  });
});
