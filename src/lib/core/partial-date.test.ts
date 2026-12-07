import { describe, expect, it } from "vitest";
import {
  buildPartialDate,
  dateParts,
  daysOfMonth,
  isPartialDate,
  weekdayOf,
} from "./partial-date.ts";

describe("规范的日期只有三种写法", () => {
  it("只写年、年月、年月日都算，日子还要对得上那个月", () => {
    expect(isPartialDate("2019")).toBe(true);
    expect(isPartialDate("2019-10")).toBe(true);
    expect(isPartialDate("2019-10-05")).toBe(true);
    expect(isPartialDate("2024-02-29")).toBe(true);
    expect(isPartialDate("0001")).toBe(true);
  });

  it.each([
    ["空着", ""],
    ["月份超出 1 到 12", "2019-13"],
    ["月份是 0", "2019-00"],
    ["日子是 0", "2019-10-00"],
    ["日子超出了那个月", "2019-04-31"],
    ["平年的 2 月 29 日", "2023-02-29"],
    ["逢百年的 2 月 29 日", "1900-02-29"],
    ["没有公元 0 年", "0000"],
    ["年份不是四位数", "999"],
    ["个位数前面没有补零", "2019-1"],
    ["个位数前面没有补零", "2019-1-5"],
    ["用斜线隔开", "2019/10/5"],
    ["用点隔开", "2019.10.5"],
    ["中文的年月日", "2019年10月5日"],
    ["只打数字", "20191005"],
    ["末尾多一个横线", "2019-10-"],
    ["前后有空格", " 2019 "],
    ["带上了时间", "2019-10-05T00:00:00"],
    ["不是日期的文字", "去年"],
  ])("不认：%s（%j）", (_name, text) => {
    expect(isPartialDate(text)).toBe(false);
  });

  it("不是文字的不认，按数字存的年份也一样", () => {
    expect(isPartialDate(2019)).toBe(false);
    expect(isPartialDate(null)).toBe(false);
    expect(isPartialDate(undefined)).toBe(false);
  });
});

describe("拆开和拼上：从日历上一层层往里选时用", () => {
  it("把日期拆成年、月、日，写到哪儿拆到哪儿", () => {
    expect(dateParts("2019")).toEqual({ year: 2019, month: null, day: null });
    expect(dateParts("2019-10")).toEqual({ year: 2019, month: 10, day: null });
    expect(dateParts("2019-10-05")).toEqual({ year: 2019, month: 10, day: 5 });
    expect(dateParts("0618-09")).toEqual({ year: 618, month: 9, day: null });
  });

  it("空着的、不是规范的拆不开", () => {
    expect(dateParts("")).toBeNull();
    expect(dateParts("2019-13")).toBeNull();
    expect(dateParts("2019/10/5")).toBeNull();
    expect(dateParts(undefined)).toBeNull();
  });

  it("年、月、日有多少拼多少，个位数前面补零", () => {
    expect(buildPartialDate(2019)).toBe("2019");
    expect(buildPartialDate(2019, 3)).toBe("2019-03");
    expect(buildPartialDate(2019, 3, 5)).toBe("2019-03-05");
    expect(buildPartialDate(2019, null, null)).toBe("2019");
    expect(buildPartialDate(618, 9, 1)).toBe("0618-09-01");
  });

  it("换了年份，原来选的日子留不住就去掉：平年没有 2 月 29 日", () => {
    expect(buildPartialDate(2024, 2, 29)).toBe("2024-02-29");
    expect(buildPartialDate(2023, 2, 29)).toBe("2023-02");
    // 留得住的照旧留着
    expect(buildPartialDate(2020, 2, 29)).toBe("2020-02-29");
    expect(buildPartialDate(2019, 4, 31)).toBe("2019-04");
  });

  it("拼出来的都是规范的写法", () => {
    for (let year = 1900; year <= 2027; year += 1) {
      for (let month = 1; month <= 12; month += 1) {
        for (const day of [1, daysOfMonth(year, month)]) {
          expect(isPartialDate(buildPartialDate(year, month, day)), `${year}-${month}-${day}`).toBe(
            true,
          );
        }
      }
    }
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
