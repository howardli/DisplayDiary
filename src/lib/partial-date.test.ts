import { describe, expect, it } from "vitest";
import {
  buildPartialDate,
  dateParts,
  daysOfMonth,
  formatDateTyping,
  isPartialDateInvalid,
  parsePartialDate,
  weekdayOf,
} from "./partial-date";

describe("日期可以只写到年、年月或年月日", () => {
  it("空着算没填", () => {
    expect(parsePartialDate("")).toEqual({ ok: true, value: undefined });
    expect(parsePartialDate("   ")).toEqual({ ok: true, value: undefined });
    expect(parsePartialDate(undefined)).toEqual({ ok: true, value: undefined });
    expect(parsePartialDate(null)).toEqual({ ok: true, value: undefined });
  });

  it("只写年、年月、年月日都认，原样留下", () => {
    expect(parsePartialDate("2019")).toEqual({ ok: true, value: "2019" });
    expect(parsePartialDate("2019-10")).toEqual({ ok: true, value: "2019-10" });
    expect(parsePartialDate("2019-10-05")).toEqual({ ok: true, value: "2019-10-05" });
  });

  it("隔开年月日的符号不讲究，个位数前面补零", () => {
    expect(parsePartialDate("2019-1-5")).toEqual({ ok: true, value: "2019-01-05" });
    expect(parsePartialDate("2019/10/5")).toEqual({ ok: true, value: "2019-10-05" });
    expect(parsePartialDate("2019.3.15")).toEqual({ ok: true, value: "2019-03-15" });
    expect(parsePartialDate("2019年10月5日")).toEqual({ ok: true, value: "2019-10-05" });
    expect(parsePartialDate("2019年10月")).toEqual({ ok: true, value: "2019-10" });
    expect(parsePartialDate("2019 10")).toEqual({ ok: true, value: "2019-10" });
    expect(parsePartialDate("2019-5")).toEqual({ ok: true, value: "2019-05" });
    expect(parsePartialDate(" 2019 ")).toEqual({ ok: true, value: "2019" });
  });

  it("只打数字也认：前四位是年，接着两位是月，最后两位是日", () => {
    // 豆瓣音乐上的发行日期就是这几种写法混着的
    expect(parsePartialDate("2001-09-14")).toEqual({ ok: true, value: "2001-09-14" });
    expect(parsePartialDate("200810")).toEqual({ ok: true, value: "2008-10" });
    expect(parsePartialDate("1973")).toEqual({ ok: true, value: "1973" });
    expect(parsePartialDate("20080513")).toEqual({ ok: true, value: "2008-05-13" });
    expect(parsePartialDate("20085")).toEqual({ ok: true, value: "2008-05" });
    expect(parsePartialDate("2008051")).toEqual({ ok: true, value: "2008-05-01" });
  });

  it("末尾多敲了一截不算错", () => {
    expect(parsePartialDate("2019-10-")).toEqual({ ok: true, value: "2019-10" });
    expect(parsePartialDate("2019-")).toEqual({ ok: true, value: "2019" });
  });

  it("按数字存着的年份也读得出来", () => {
    expect(parsePartialDate(2019)).toEqual({ ok: true, value: "2019" });
  });
});

describe("读不出来的日期", () => {
  it.each([
    ["月份超出 1 到 12", "2019-13"],
    ["月份是 0", "2019-00"],
    ["日子是 0", "2019-10-00"],
    ["日子超出了那个月", "2019-04-31"],
    ["平年的 2 月 29 日", "2023-02-29"],
    ["没有月份却写了日子", "2019--05"],
    ["没有公元 0 年", "0000"],
    ["年份不是四位数", "999"],
    ["年份不是四位数", "20190"],
    ["不是日期的文字", "去年"],
    ["带上了时间", "2019-10-05T00:00:00"],
  ])("%s：%s", (_name, text) => {
    expect(parsePartialDate(text)).toEqual({ ok: false });
    expect(isPartialDateInvalid(text)).toBe(true);
  });

  it("闰年的 2 月 29 日算对", () => {
    expect(parsePartialDate("2024-02-29")).toEqual({ ok: true, value: "2024-02-29" });
    // 逢百年不是闰年，能被 400 整除的才是
    expect(parsePartialDate("1900-02-29")).toEqual({ ok: false });
    expect(parsePartialDate("2000-02-29")).toEqual({ ok: true, value: "2000-02-29" });
  });

  it("空着不算写错", () => {
    expect(isPartialDateInvalid("")).toBe(false);
  });
});

/** 像真人那样一个字一个字地打，每打一个字，输入框里的字都经过一遍整理。 */
function type(keys: string): string {
  let text = "";
  for (const key of keys) {
    text = formatDateTyping(text + key);
  }
  return text;
}

describe("边打字边整理日期", () => {
  it("只打数字：前四位是年，接着按能不能组成月份切出月和日，横线自己补上", () => {
    // 5 月：5 只有一位，后面的数字归日子
    expect(type("201751")).toBe("2017-5-1");
    expect(type("201733")).toBe("2017-3-3");
    // 12 月：1 后面跟着 2，凑成两位的月份
    expect(type("201712")).toBe("2017-12");
    expect(type("20171225")).toBe("2017-12-25");
    // 13 不是月份，所以 1 是 1 月，3 是日子
    expect(type("201713")).toBe("2017-1-3");
    // 0 开头的月份一定是两位的，先等着
    expect(type("20170")).toBe("2017-0");
    expect(type("201705")).toBe("2017-05");
    expect(type("20170513")).toBe("2017-05-13");
    // 只打到年
    expect(type("2017")).toBe("2017");
    // 日子最多两位，多打的不算
    expect(type("2017333")).toBe("2017-3-33");
  });

  it("自己敲了分隔符，就照敲的断：2017-1-2 是 1 月 2 日，不是 12 月", () => {
    expect(type("2017-1-2")).toBe("2017-1-2");
    expect(type("2017/1/2")).toBe("2017-1-2");
    expect(type("2017.3.3")).toBe("2017-3-3");
    expect(type("2017年3月3日")).toBe("2017-3-3");
    expect(type("2017 3")).toBe("2017-3");
  });

  it("补上去的横线后面接着打，不会和月份粘在一起", () => {
    // 打到 2017-3 之后再打一个 3：是 3 月 3 日
    expect(type("201733")).toBe("2017-3-3");
    expect(type("2017-33")).toBe("2017-3-3");
    expect(formatDateTyping("2017-33")).toBe("2017-3-3");
  });

  it("末尾的横线留着，表示这一段写完了；日子写过了之后就不再留", () => {
    expect(type("2017-")).toBe("2017-");
    expect(type("2017-3-")).toBe("2017-3-");
    expect(type("2017-3-3-")).toBe("2017-3-3");
  });

  it("退格删到横线上，横线跟着消失", () => {
    // 从 2017-3 删掉 3，输入框里剩下 2017-，再删就回到 2017
    expect(formatDateTyping("2017-")).toBe("2017-");
    expect(formatDateTyping("2017")).toBe("2017");
    // 从 2017-10- 删掉 0，剩下 2017-10-
    expect(formatDateTyping("2019-10-")).toBe("2019-10-");
    expect(formatDateTyping("2019-1")).toBe("2019-1");
  });

  it("不补零，离开输入框时才规范", () => {
    expect(formatDateTyping("2019年10月5日")).toBe("2019-10-5");
    expect(parsePartialDate("2019-10-5")).toEqual({ ok: true, value: "2019-10-05" });
  });

  it("一个数字都没有就是空的；还没打年份就敲分隔符也不算", () => {
    expect(formatDateTyping("去年")).toBe("");
    expect(formatDateTyping("-")).toBe("");
    expect(formatDateTyping("")).toBe("");
  });
});

describe("拆开和拼上：从日历上一层层往里选时用", () => {
  it("把日期拆成年、月、日，写到哪儿拆到哪儿", () => {
    expect(dateParts("2019")).toEqual({ year: 2019, month: null, day: null });
    expect(dateParts("2019-10")).toEqual({ year: 2019, month: 10, day: null });
    expect(dateParts("2019-10-05")).toEqual({ year: 2019, month: 10, day: 5 });
    expect(dateParts("0618-09")).toEqual({ year: 618, month: 9, day: null });
  });

  it("空着的、读不出来的拆不开", () => {
    expect(dateParts("")).toBeNull();
    expect(dateParts("2019-13")).toBeNull();
    expect(dateParts(undefined)).toBeNull();
  });

  it("年、月、日有多少拼多少，个位数前面补零", () => {
    expect(buildPartialDate(2019)).toBe("2019");
    expect(buildPartialDate(2019, 3)).toBe("2019-03");
    expect(buildPartialDate(2019, 3, 5)).toBe("2019-03-05");
    expect(buildPartialDate(2019, null, null)).toBe("2019");
  });

  it("换了年份，原来选的日子留不住就去掉：平年没有 2 月 29 日", () => {
    expect(buildPartialDate(2024, 2, 29)).toBe("2024-02-29");
    expect(buildPartialDate(2023, 2, 29)).toBe("2023-02");
    // 留得住的照旧留着
    expect(buildPartialDate(2020, 2, 29)).toBe("2020-02-29");
    expect(buildPartialDate(2019, 4, 31)).toBe("2019-04");
  });

  it("每个月有几天", () => {
    expect(daysOfMonth(2024, 2)).toBe(29);
    expect(daysOfMonth(1900, 2)).toBe(28);
    expect(daysOfMonth(2000, 2)).toBe(29);
    expect(daysOfMonth(2019, 4)).toBe(30);
    expect(daysOfMonth(2019, 12)).toBe(31);
  });

  it("那一天是星期几，星期日是 0", () => {
    // 2024 年 1 月 1 日是星期一；2000 年 1 月 1 日是星期六
    expect(weekdayOf(2024, 1, 1)).toBe(1);
    expect(weekdayOf(2000, 1, 1)).toBe(6);
    // 1900 年 3 月 1 日是星期四；再往前的年份也算得对：公元 99 年 3 月 1 日是星期日，公元 1 年 1 月 1 日是星期一
    expect(weekdayOf(1900, 3, 1)).toBe(4);
    expect(weekdayOf(99, 3, 1)).toBe(0);
    expect(weekdayOf(1, 1, 1)).toBe(1);
  });
});
