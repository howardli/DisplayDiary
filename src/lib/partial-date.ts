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

// ---------- 从页面上读到的日期 ----------

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
// 全角的点、横线也当分隔符
const DATE_MARKS: Record<string, string> = { "．": ".", "－": "-", "—": "-", "–": "-" };

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * 页面上的日期有好几种写法，整理成规范的 2019、2019-10、2019-10-05：
 * 2001-09-14、2008/10、2005年9月24日、2005年9月、1999年、20061121，英文的 17 October, 2000、June 8, 2004、January 1995，
 * 月、日在前年在后的 10 / 2004、19 / 03 / 2001。书的出版时间和唱片的发行时间都用它。
 * 月、日写了 0 的（2003-06-00、2005-00）当作没有写；月的位子上写了一个大于 12 的数、日的位子上写着一个月份的（2005-27-09）是把月和日写反了。
 * 月份、日子对不上的（13 月、2 月 30 日）和认不出的写法都返回 null。
 */
export function normalizeDate(text: string | null | undefined): string | null {
  // 连着的横线当一个（2011--05-02），末尾多出来的点、斜杠去掉（2008.12.01.）
  const source = squash(text ?? "")
    .replace(/[．－—–]/g, (mark) => DATE_MARKS[mark])
    .replace(/-+/g, "-")
    .replace(/[./]+$/, "");
  const month = (name: string) => MONTHS[name.toLowerCase().replace(/\.$/, "")] ?? Number.NaN;
  let match: RegExpExecArray | null;
  // 年一定有；月、日没有时是 undefined，英文的月份不认识时是 NaN
  let parts: [number, number | undefined, number | undefined] | null = null;
  // 分隔符是横线、斜杠、点或者空格，两边可以再带着空格（2004 / 07 / 23）
  if (
    (match = /^(\d{4})(?:((?:\s*[-/.]\s*|\s+)\d{1,2})(?:((?:\s*[-/.]\s*|\s+)\d{1,2}))?|年(\d{1,2})?(?:月(\d{1,2})?日?)?)?$/.exec(
      source,
    ))
  ) {
    // 月、日前面带着分隔符（-03、/10、.5），只留数字
    const digits = (text: string | undefined) =>
      text === undefined ? undefined : Number(text.replace(/\D/g, ""));
    parts = [Number(match[1]), digits(match[2] ?? match[4]), digits(match[3] ?? match[5])];
  } else if ((match = /^(\d{4})(\d{2})(\d{2})$/.exec(source)) || (match = /^(\d{4})(\d{2})$/.exec(source))) {
    parts = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{1,2})\s+([A-Za-z]+\.?),?\s+(\d{4})$/.exec(source))) {
    parts = [Number(match[3]), month(match[2]), Number(match[1])];
  } else if ((match = /^([A-Za-z]+\.?)\s+(\d{1,2}),?\s+(\d{4})$/.exec(source))) {
    parts = [Number(match[3]), month(match[1]), Number(match[2])];
  } else if ((match = /^([A-Za-z]+\.?)\s*(\d{4})$/.exec(source))) {
    parts = [Number(match[2]), month(match[1]), undefined];
  } else if ((match = /^(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(source))) {
    // 月在前、年在后
    parts = [Number(match[2]), Number(match[1]), undefined];
  } else if ((match = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(source))) {
    // 日、月在前、年在后
    parts = [Number(match[3]), Number(match[2]), Number(match[1])];
  }
  if (!parts || Number.isNaN(parts[1]) || Number.isNaN(parts[2])) return null;
  const [year, m, day] = parts;
  const swapped = day !== undefined && m !== undefined && m > 12 && day >= 1 && day <= 12;
  const value =
    day !== undefined && m !== undefined && day > 0
      ? `${year}-${pad(swapped ? day : m)}-${pad(swapped ? m : day)}`
      : m !== undefined && m > 0
        ? `${year}-${pad(m)}`
        : `${year}`;
  return isPartialDate(value) ? value : null;
}
