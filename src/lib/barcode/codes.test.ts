import { describe, expect, it } from "vitest";
import { BUILT_IN, FREE_TEMPLATE } from "@/lib/templates/registry";
import {
  barcodeField,
  codeAliases,
  isEan13,
  isEan8,
  isIsbn10,
  isIsbn13,
  isUpcA,
  isUpcE,
  isbn10To13,
  isbn13To10,
  normalizeCode,
  parseCode,
  upcEToA,
} from "./codes";

describe("规范化", () => {
  it("去掉空格和连字符，字母转成大写", () => {
    expect(normalizeCode(" 978-7-111-40701-0 ")).toBe("9787111407010");
    expect(normalizeCode("ab-12 cd")).toBe("AB12CD");
    expect(normalizeCode("")).toBe("");
  });
});

describe("校验位", () => {
  it("EAN-13", () => {
    expect(isEan13("4006381333931")).toBe(true);
    expect(isEan13("5901234123457")).toBe(true);
    expect(isEan13("4006381333932")).toBe(false);
    expect(isEan13("400638133393")).toBe(false);
  });

  it("EAN-8", () => {
    expect(isEan8("96385074")).toBe(true);
    expect(isEan8("96385075")).toBe(false);
  });

  it("UPC-A 等于前面补了 0 的 EAN-13", () => {
    expect(isUpcA("036000291452")).toBe(true);
    expect(isUpcA("036000291453")).toBe(false);
  });

  it("UPC-E 能还原成 12 位的 UPC-A，校验位对不上就不认", () => {
    expect(isUpcE("01278907")).toBe(true);
    expect(upcEToA("01278907")).toBe("012000007897");
    expect(upcEToA("01278904")).toBeNull();
    // 最后一个数据位是 0 到 2、3、4、5 以上的，省掉的 0 放回的位置都不一样。
    // 前七位是号码体系和六个数据位，最后一位校验位挨个试
    for (const data of ["0123400", "0123412", "0123433", "0123444", "0123455", "0123499"]) {
      let found = 0;
      for (let check = 0; check <= 9; check++) {
        const expanded = upcEToA(`${data}${check}`);
        // 只有校验位对得上的那一个能还原，其余都返回 null
        if (expanded) {
          found++;
          expect(expanded).toHaveLength(12);
          expect(expanded.endsWith(String(check))).toBe(true);
          expect(isUpcA(expanded)).toBe(true);
        }
      }
      expect(found, data).toBe(1);
    }
  });

  it("ISBN", () => {
    expect(isIsbn13("9780306406157")).toBe(true);
    // 979 开头的也是 ISBN；977 开头的是期刊，不是
    expect(isIsbn13("9791234567896")).toBe(true);
    expect(isIsbn13("9771234567898")).toBe(false);
    expect(isIsbn10("0306406152")).toBe(true);
    expect(isIsbn10("0306406153")).toBe(false);
    // 最后一位是 X
    expect(isIsbn10("043942089X")).toBe(true);
  });

  it("10 位和 13 位互转", () => {
    expect(isbn10To13("0306406152")).toBe("9780306406157");
    expect(isbn13To10("9780306406157")).toBe("0306406152");
    // 979 开头的没有 10 位写法
    expect(isbn13To10("9798765432165")).toBeNull();
    expect(isbn10To13("0306406153")).toBeNull();
  });
});

describe("认一个码", () => {
  it("书的条码认成 ISBN，同时是 EAN-13", () => {
    expect(parseCode("978-0-306-40615-7")).toEqual({
      code: "9780306406157",
      kind: "isbn13",
      valid: true,
      gtin: "9780306406157",
      isbn: "9780306406157",
    });
  });

  it("手输的 10 位 ISBN 转成 13 位", () => {
    expect(parseCode("0306406152")).toEqual({
      code: "0306406152",
      kind: "isbn10",
      valid: true,
      gtin: "9780306406157",
      isbn: "9780306406157",
    });
  });

  it("唱片的条码认成 EAN-13，不是 ISBN", () => {
    expect(parseCode("4988001 234562")).toMatchObject({
      code: "4988001234562",
      kind: "ean13",
      valid: true,
      isbn: null,
    });
  });

  it("UPC 统一成 13 位", () => {
    expect(parseCode("036000291452")).toMatchObject({
      kind: "upc",
      valid: true,
      gtin: "0036000291452",
    });
    expect(parseCode("01278907")).toMatchObject({
      kind: "upc",
      valid: true,
      gtin: "0012000007897",
    });
  });

  it("EAN-8 转不成 13 位，但也认", () => {
    expect(parseCode("96385074")).toMatchObject({ kind: "ean8", valid: true, gtin: null });
  });

  it("校验位对不上的多半是扫错了，不要拿去查", () => {
    expect(parseCode("4006381333932")).toMatchObject({ valid: false });
    expect(parseCode("9780306406158")).toMatchObject({ valid: false });
  });

  it("别的条码只看字符和长短", () => {
    expect(parseCode("AB-123456")).toMatchObject({ kind: "other", valid: true });
    expect(parseCode("A1")).toMatchObject({ kind: "other", valid: false });
    expect(parseCode("")).toMatchObject({ kind: "other", valid: false });
  });
});

describe("在库里找这个码", () => {
  it("ISBN 的两种写法都试，还有原样", () => {
    expect(codeAliases(parseCode("9780306406157"))).toEqual(["9780306406157", "0306406152"]);
    expect(codeAliases(parseCode("0306406152"))).toEqual(["0306406152", "9780306406157"]);
  });

  it("UPC 试补了 0 的和没补的", () => {
    expect(codeAliases(parseCode("036000291452"))).toEqual(["036000291452", "0036000291452"]);
    expect(codeAliases(parseCode("01278907"))).toEqual(["01278907", "0012000007897"]);
  });

  it("别的码只有它自己", () => {
    expect(codeAliases(parseCode("96385074"))).toEqual(["96385074"]);
  });
});

describe("条码记在哪个字段", () => {
  it("书是 ISBN，唱片和游戏是版本上的条码，自由添加是藏品上的“条码”，没选模板就没有", () => {
    expect(barcodeField(BUILT_IN.book)).toBe("isbn");
    expect(barcodeField(BUILT_IN.music)).toBe("barcode");
    expect(barcodeField(BUILT_IN.game)).toBe("barcode");
    expect(barcodeField(FREE_TEMPLATE)).toBe("barcode");
    expect(barcodeField(undefined)).toBeNull();
  });
});
