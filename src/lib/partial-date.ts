// 日期的写法：可以不填，或者只写到年（2019）、年月（2019-10）、年月日（2019-10-05）。
// 入手日期和模板里的日期字段都按它来记，存的就是这三种写法的文字，别的一律不认。
// 同一年的几种写法里，写得越细的排在越后面，所以按字典序排先后也大体是从早到晚。
// 这是不查数据库的纯函数，浏览器、服务器、导入脚本共用，所以不引入只能在某一端用的东西。
// validation.ts 要用 node 直接加载，从那里引这个文件时带着扩展名。

/** 规范的日期：2019、2019-10 或者 2019-10-05 */
export type PartialDate = string;

/** 一个日期拆开来的样子：年一定有，月和日可以没有 */
export interface DateParts {
  year: number;
  month: number | null;
  day: number | null;
}

// 年、月、日之间就是横线，月和日都是两位
const PATTERN = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** 那个月有几天 */
export const daysOfMonth = (year: number, month: number) =>
  [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * 是不是一个规范的日期：2019、2019-10 或者 2019-10-05，月份和日子还要对得上
 * （没有 13 月，平年没有 2 月 29 日）。空着的、别的写法的都不算。
 */
export function isPartialDate(text: unknown): text is PartialDate {
  if (typeof text !== "string") return false;
  const match = PATTERN.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = match[2] === undefined ? null : Number(match[2]);
  const day = match[3] === undefined ? null : Number(match[3]);
  // 没有公元 0 年
  if (year < 1 || (month !== null && (month < 1 || month > 12))) return false;
  return day === null || (month !== null && day >= 1 && day <= daysOfMonth(year, month));
}

/** 把规范的日期拆成年、月、日，写到哪儿拆到哪儿。不是规范的日期时是 null。 */
export function dateParts(text: unknown): DateParts | null {
  if (!isPartialDate(text)) return null;
  const [year, month, day] = text.split("-").map(Number);
  return { year, month: month ?? null, day: day ?? null };
}

/**
 * 由年、月、日拼出一个规范的日期，月、日可以不给。
 * 日子对不上那一年那一月时（2 月 30 日）就不要日子，月份对不上时就不要月份：
 * 从日历上一层层往里选、回头换了年份时，原来选的月、日能留的留着，留不了的去掉。
 */
export function buildPartialDate(
  year: number,
  month?: number | null,
  day?: number | null,
): PartialDate {
  const text = String(year).padStart(4, "0");
  if (month === undefined || month === null || month < 1 || month > 12) return text;
  if (day === undefined || day === null || day < 1 || day > daysOfMonth(year, month)) {
    return `${text}-${pad(month)}`;
  }
  return `${text}-${pad(month)}-${pad(day)}`;
}

/** 那一天是星期几：0 是星期日，1 是星期一…… */
export function weekdayOf(year: number, month: number, day: number): number {
  const date = new Date(0);
  // 不能直接写 Date.UTC(年, 月, 日)：它把 0 到 99 年当成 1900 到 1999 年
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCDay();
}
