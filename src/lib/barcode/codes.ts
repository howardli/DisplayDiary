// 扫到的条码怎么认：规范化、校验位数和校验位、认出是不是 ISBN。纯函数，不查数据库。
// 扫码页、条码解析和测试都用它。

import type { CategoryId } from "@/lib/categories/registry";

export type CodeKind = "isbn13" | "isbn10" | "ean13" | "ean8" | "upc" | "other";

export interface ParsedCode {
  // 规范化之后的码：只留数字和大写字母
  code: string;
  kind: CodeKind;
  // 是不是认得的条码格式，而且校验位对得上
  valid: boolean;
  // 统一成 13 位的 EAN：UPC 前面补 0，ISBN-10 转成 13 位。EAN-8 和别的码转不了，是 null
  gtin: string | null;
  // 是 ISBN 时的 13 位写法
  isbn: string | null;
}

const digits = (code: string) => code.split("").map(Number);

/** 去掉空格和连字符，只留数字和字母，字母转成大写。 */
export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

// EAN-13（和前面补了 0 的 UPC-A）的校验位：奇数位乘 1、偶数位乘 3，加起来凑到 10 的倍数差多少
function ean13CheckDigit(first12: string): number {
  const sum = digits(first12).reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

export function isEan13(code: string): boolean {
  return (
    /^[0-9]{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12])
  );
}

export function isEan8(code: string): boolean {
  if (!/^[0-9]{8}$/.test(code)) return false;
  const [d0, d1, d2, d3, d4, d5, d6, d7] = digits(code);
  const sum = d0 * 3 + d1 + d2 * 3 + d3 + d4 * 3 + d5 + d6 * 3;
  return (10 - (sum % 10)) % 10 === d7;
}

export function isUpcA(code: string): boolean {
  // UPC-A 前面补一个 0 就是 EAN-13
  return /^[0-9]{12}$/.test(code) && isEan13(`0${code}`);
}

/** UPC-E 是压短的 8 位 UPC-A：第一位是 0 或 1，最后一位是校验位。 */
export function isUpcE(code: string): boolean {
  return /^[01][0-9]{6}[0-9]$/.test(code) && upcEToA(code) !== null;
}

/**
 * 把 UPC-E 还原成 12 位的 UPC-A。校验位对不上时返回 null。
 * UPC-E 是 8 位：号码体系 1 位、数据 6 位、校验位 1 位。它省掉了 UPC-A 里连续的 0，
 * 省在哪儿由最后一个数据位（第六位）决定。
 */
export function upcEToA(code: string): string | null {
  if (!/^[01][0-9]{6}[0-9]$/.test(code)) return null;
  const [ns, x1, x2, x3, x4, x5, x6, check] = code.split("");
  // UPC-A 是 号码体系 1 位 + 厂商 5 位 + 商品 5 位，下面拼出来的是前 11 位，最后再接上校验位
  const expanded = ["0", "1", "2"].includes(x6)
    ? `${ns}${x1}${x2}${x6}0000${x3}${x4}${x5}`
    : x6 === "3"
      ? `${ns}${x1}${x2}${x3}00000${x4}${x5}`
      : x6 === "4"
        ? `${ns}${x1}${x2}${x3}${x4}00000${x5}`
        : `${ns}${x1}${x2}${x3}${x4}${x5}0000${x6}`;
  return isUpcA(expanded + check) ? expanded + check : null;
}

/** 13 位的 ISBN：978 或 979 开头的 EAN-13。 */
export function isIsbn13(code: string): boolean {
  return /^(978|979)[0-9]{10}$/.test(code) && isEan13(code);
}

/** 10 位的 ISBN：加权和是 11 的倍数，最后一位可以是 X。 */
export function isIsbn10(code: string): boolean {
  if (!/^[0-9]{9}[0-9X]$/.test(code)) return false;
  const chars = code.split("");
  const sum = chars.slice(0, 9).reduce((total, char, index) => total + Number(char) * (10 - index), 0);
  const check = chars[9] === "X" ? 10 : Number(chars[9]);
  return (sum + check) % 11 === 0;
}

export function isbn10To13(code: string): string | null {
  if (!isIsbn10(code)) return null;
  const core = `978${code.slice(0, 9)}`;
  return core + ean13CheckDigit(core);
}

/** 13 位转 10 位。979 开头的转不了，它们没有 10 位的写法。 */
export function isbn13To10(code: string): string | null {
  if (!isIsbn13(code) || !code.startsWith("978")) return null;
  const core = code.slice(3, 12);
  const sum = digits(core).reduce((total, digit, index) => total + digit * (10 - index), 0);
  const check = (11 - (sum % 11)) % 11;
  return core + (check === 10 ? "X" : String(check));
}

const OTHER_CODE = /^[0-9A-Z]{4,40}$/;

/**
 * 认一个扫到或者手输的码。
 * 校验位对不上的 EAN、UPC、ISBN 多半是扫错了，valid 是 false，调用方不要拿它去查。
 * Code 128、Code 39 这类没有统一的校验位，只看长短和字符，所以靠扫码页多读几帧来确认。
 */
export function parseCode(raw: string): ParsedCode {
  const code = normalizeCode(raw);
  const plain: ParsedCode = { code, kind: "other", valid: false, gtin: null, isbn: null };
  if (code === "") return plain;

  if (isIsbn13(code)) return { code, kind: "isbn13", valid: true, gtin: code, isbn: code };
  if (isEan13(code)) return { code, kind: "ean13", valid: true, gtin: code, isbn: null };
  if (isUpcA(code)) return { code, kind: "upc", valid: true, gtin: `0${code}`, isbn: null };
  if (isUpcE(code)) return { code, kind: "upc", valid: true, gtin: `0${upcEToA(code)}`, isbn: null };

  if (isIsbn10(code)) {
    const thirteen = isbn10To13(code)!;
    return { code, kind: "isbn10", valid: true, gtin: thirteen, isbn: thirteen };
  }
  if (isEan8(code)) return { code, kind: "ean8", valid: true, gtin: null, isbn: null };
  // 长得像 EAN、UPC、ISBN，但是校验位对不上：扫错了
  if (/^([0-9]{12,13}|[01]?[0-9]{9}[0-9X]|[0-9]{8})$/.test(code)) {
    return { ...plain, kind: code.length === 13 ? "ean13" : code.length === 8 ? "ean8" : "upc" };
  }
  // 其余的当成 Code 128、Code 39 这类
  return { ...plain, valid: OTHER_CODE.test(code) };
}

/**
 * 在库里找这个码时，各种写法都试一遍：UPC 补了 0 的，ISBN 的 10 位和 13 位。
 * 第一项就是规范化之后的码。
 */
export function codeAliases(parsed: ParsedCode): string[] {
  const found = new Set<string>([parsed.code]);
  for (const code of [parsed.gtin, parsed.isbn]) {
    if (!code) continue;
    found.add(code);
    const ten = isbn13To10(code);
    if (ten) found.add(ten);
    const thirteen = isbn10To13(code);
    if (thirteen) found.add(thirteen);
  }
  return [...found];
}

/** 这个字段模板把条码记在版本层的哪个字段。自由添加没有这样的字段，记在自己补充的信息里。 */
export function barcodeField(template: CategoryId | undefined): string | null {
  if (template === "book") return "isbn";
  if (template === "music" || template === "game") return "barcode";
  return null;
}

/** 自由添加的藏品把扫到的条码记成一条“条码：…”的补充信息，名字固定成这个。 */
export const CODE_ROW_NAME = "条码";

/** 这样的一行，可以直接放进表单的补充信息里。 */
export const codeRow = (code: string) => ({ name: CODE_ROW_NAME, value: code });
