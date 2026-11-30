// 日期的写法：可以不填，或者只写到年（2019）、年月（2019-10）、年月日（2019-10-05）。
// 入手日期和模板里的日期字段都按它来记，存的就是规范化之后的这几种文字；
// 同一年的几种写法里，写得越细的排在越后面，所以按字典序排先后也大体是从早到晚。
// 这是不查数据库的纯函数，浏览器、服务器、导入脚本共用，所以不引入只能在某一端用的东西。
// validation.ts 要用 node 直接加载，从那里引这个文件时带着扩展名。

/** 规范化之后的日期：2019、2019-10 或者 2019-10-05 */
export type PartialDate = string;

export type DateParse = { ok: true; value: PartialDate | undefined } | { ok: false };

// 年、月、日之间隔着什么不讲究：2019-10-05、2019/10/5、2019年10月5日、20191005 都认
const PATTERN = /^(\d{4})(?:\D?(\d{1,2})(?:\D?(\d{1,2}))?)?$/;

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const daysInMonth = (year: number, month: number) =>
  [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * 把写下来的日期读成规范化的那一种。空着算没填（value 是 undefined）；读不出来时 ok 是 false。
 */
export function parsePartialDate(text: unknown): DateParse {
  // 目录里的年份有的是按数字存的
  const raw = typeof text === "number" ? String(text) : typeof text === "string" ? text : "";
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: undefined };

  // 末尾多出来的一截（2019-10- 的横线、2019年10月5日 的“日”）不算错
  const match = PATTERN.exec(trimmed.replace(/\D+$/, ""));
  if (!match) return { ok: false };
  const year = Number(match[1]);
  const month = match[2] === undefined ? undefined : Number(match[2]);
  const day = match[3] === undefined ? undefined : Number(match[3]);
  // 没有公元 0 年；日子要看那一个月有几天，闰年的 2 月 29 日也算
  if (year < 1 || (month !== undefined && (month < 1 || month > 12))) return { ok: false };
  if (day !== undefined && (month === undefined || day < 1 || day > daysInMonth(year, month))) {
    return { ok: false };
  }

  return {
    ok: true,
    value:
      day !== undefined && month !== undefined
        ? `${match[1]}-${pad(month)}-${pad(day)}`
        : month !== undefined
          ? `${match[1]}-${pad(month)}`
          : match[1],
  };
}

/** 写了东西，可是读不出来。空着不算。 */
export const isPartialDateInvalid = (text: unknown): boolean => {
  const parsed = parsePartialDate(text);
  return !parsed.ok;
};

// ---------- 从日历上一层层往里选时用的 ----------

/** 一个日期拆开来的样子：年一定有，月和日可以没有 */
export interface DateParts {
  year: number;
  month: number | null;
  day: number | null;
}

/** 把规范的日期拆成年、月、日。空着或者读不出来时是 null。 */
export function dateParts(text: unknown): DateParts | null {
  const parsed = parsePartialDate(text);
  if (!parsed.ok || parsed.value === undefined) return null;
  const [year, month, day] = parsed.value.split("-").map(Number);
  return { year, month: month ?? null, day: day ?? null };
}

/** 那个月有几天 */
export const daysOfMonth = daysInMonth;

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
  if (day === undefined || day === null || day < 1 || day > daysInMonth(year, month)) {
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

/**
 * 接在年后面的那几个数字，哪些是月、哪些是日。月份从 0 或者 1 开头的才有两位：
 * 05、12 是月份；5、7 只有一位，后面的数字归日子。所以 33 是 3 月 3 日，13 是 1 月 3 日，12 是 12 月。
 * 只有一位、后面还没有数字时（2017-1），先当它是月份，接着打再说。
 */
function splitMonthDay(rest: string): [month: string, day: string] {
  if (rest === "") return ["", ""];
  if (rest[0] === "0") return [rest.slice(0, 2), rest.slice(2, 4)];
  if (rest[0] === "1" && rest[1] !== undefined && rest[1] <= "2") {
    return [rest.slice(0, 2), rest.slice(2, 4)];
  }
  return [rest[0], rest.slice(1, 3)];
}

/**
 * 一边打字一边整理日期：年和月、月和日之间补上横线，别的分隔符（斜线、点、“年月日”）都换成横线。
 * 只管一路往下打的情形：
 * - 只打数字时，前四位是年，接着按 splitMonthDay 切出月，剩下的是日：2017、2017-5、2017-5-1、2017-12、2017-12-2……
 * - 自己敲了横线，就照敲的断：2017-1-2 是 1 月 2 日，不会被当成 12 月。
 * - 末尾的横线留着，表示这一段写完了，接着打的数字归到下一段；日子写过了之后就不再留。
 * 这里只补横线，不补零：2017-3-3 要到离开输入框时才规范成 2017-03-03。
 * 在中间改的时候不走这里（动了文字光标会跳），照原样留着。
 */
export function formatDateTyping(raw: string): string {
  // 各种分隔符都当成横线，连着的几个算一个
  const parts = raw.replace(/\D+/g, "-").split("-");
  const year = parts[0].slice(0, 4);
  // 还没打年份就先敲了分隔符
  if (year === "" && parts.length > 1) return "";

  // 自己敲了横线把月份断开：2017-1-2 是 1 月 2 日。日子还没打的时候（2017-3-）横线留着
  if (parts.length >= 3) {
    const [month] = splitMonthDay(parts[1].slice(0, 4));
    const day = parts.slice(2).join("").slice(0, 2);
    return day === "" ? `${year}-${month}-` : `${year}-${month}-${day}`;
  }

  // 2017- ：刚敲了分隔符，月份还没打
  if (parts[1] === "") return `${year}-`;

  // 只打了一串数字，或者年份后面已经跟着几位：按能不能组成月份来切
  const [month, day] = splitMonthDay(parts.length === 1 ? parts[0].slice(4, 8) : parts[1]);
  let text = year;
  if (month !== "") text += `-${month}`;
  if (day !== "") text += `-${day}`;
  return text;
}
