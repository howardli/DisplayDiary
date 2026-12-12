import { describe, expect, it } from "vitest";
import { sanitizeAttributes } from "./sanitize.ts";
import { BUILT_IN } from "../templates/built-in.ts";

describe("导入前校验字段", () => {
  it("合规的字段规范化后留下", () => {
    expect(
      sanitizeAttributes(
        { author: "  余华 ", originalLanguage: "中文" },
        BUILT_IN.book,
        "work",
      ),
    ).toEqual({ author: "余华", originalLanguage: "中文" });
  });

  it("这一层没定义的键被丢掉", () => {
    expect(
      sanitizeAttributes({ author: "余华", publisher: "x" }, BUILT_IN.book, "work"),
    ).toEqual({ author: "余华" });
    expect(sanitizeAttributes({ author: "余华" }, BUILT_IN.game, "work")).toEqual({});
  });

  it("不合规的字段被丢掉，旁边的照常留下", () => {
    expect(
      sanitizeAttributes(
        { developer: "FromSoftware", firstReleaseYear: "明年" },
        BUILT_IN.game,
        "work",
      ),
    ).toEqual({ developer: "FromSoftware" });
  });

  it("必填的字段缺着也不影响别的字段", () => {
    expect(
      sanitizeAttributes({ publisher: "作家出版社" }, BUILT_IN.book, "edition"),
    ).toEqual({ publisher: "作家出版社" });
  });

  it("数字字段接受写成字符串的数字", () => {
    expect(
      sanitizeAttributes({ firstReleaseYear: "2015" }, BUILT_IN.game, "work"),
    ).toEqual({ firstReleaseYear: 2015 });
  });

  it("候选项里没有、又不许自填的取值被丢掉", () => {
    expect(
      sanitizeAttributes({ mediaFormat: "全息" }, BUILT_IN.music, "edition"),
    ).toEqual({});
    expect(
      sanitizeAttributes({ mediaFormat: "cd" }, BUILT_IN.music, "edition"),
    ).toEqual({ mediaFormat: "cd" });
  });

  it("允许自填的字段，没见过的写法照原样留着", () => {
    expect(
      sanitizeAttributes({ binding: "线装" }, BUILT_IN.book, "edition"),
    ).toEqual({ binding: "线装" });
  });

  it("空值和 null 当作没填", () => {
    expect(
      sanitizeAttributes({ author: null, publisher: "", translator: undefined }, BUILT_IN.book, "edition"),
    ).toEqual({});
  });
});
