import { describe, expect, it } from "vitest";
import { CATEGORIES } from "@/lib/categories/registry";
import { carryCode, emptyState, type FormState } from "./form-state";

// 一张自由的表单，补充信息里记着一个扫到的条码
const freeWithCode = (code: string): FormState => ({
  ...emptyState("other"),
  custom: [
    { name: "材质", value: "纸" },
    { name: "条码", value: code },
  ],
});

// 一张书籍的表单，版本上记着 ISBN
const bookWithCode = (code: string): FormState => ({
  ...emptyState("book", CATEGORIES.book),
  edition: { format: "physical", isbn: code },
});

describe("换类别时带着扫到的条码", () => {
  it("从自由添加换成书籍：条码从补充信息挪进 ISBN 一栏，别的行留着", () => {
    const next = carryCode(
      freeWithCode("9780306406157"),
      emptyState("book", CATEGORIES.book),
      CATEGORIES.other,
      CATEGORIES.book,
    );
    expect(next.edition).toEqual({ format: "physical", isbn: "9780306406157" });
    expect(next.custom).toEqual([{ name: "材质", value: "纸" }]);
  });

  it("从书籍换成自由添加：ISBN 挪回补充信息", () => {
    const next = carryCode(
      bookWithCode("9780306406157"),
      emptyState("other"),
      CATEGORIES.book,
      CATEGORIES.other,
    );
    expect(next.custom).toEqual([{ name: "条码", value: "9780306406157" }]);
  });

  it("从书籍换成唱片：号码挪进唱片的“条码”一栏", () => {
    const next = carryCode(
      bookWithCode("9780306406157"),
      emptyState("music", CATEGORIES.music),
      CATEGORIES.book,
      CATEGORIES.music,
    );
    expect(next.edition.isbn).toBeUndefined();
    expect(next.edition.barcode).toBe("9780306406157");
    expect(next.custom).toEqual([]);
  });

  it("没有条码就原样交回去", () => {
    const plain = emptyState("book", CATEGORIES.book);
    expect(carryCode(emptyState("other"), plain, CATEGORIES.other, CATEGORIES.book)).toBe(plain);
  });
});
