import { describe, expect, it } from "vitest";
import { CATEGORIES } from "@/lib/categories/registry";
import { buildPayload, carryCode, emptyState, type FormState } from "./form-state";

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

describe("提交的内容里带哪个编号", () => {
  // 一个游戏的作品已经选好，正在挑是哪个版本
  const choosing: FormState = {
    ...emptyState("game", CATEGORIES.game),
    mode: "pickVersion",
    title: "The Witcher 3: Wild Hunt",
    workId: "work-1",
    versionCount: 6,
  };

  it("还在挑版本时带上作品的编号、不带版本的编号：服务器会当成在它下面新增版本去校验，不会新建出重复的作品", () => {
    const payload = buildPayload(choosing, CATEGORIES.game);

    expect(payload.workId).toBe("work-1");
    expect(payload.editionId).toBeUndefined();
  });

  it("选好了版本就只带版本的编号", () => {
    const payload = buildPayload(
      { ...choosing, mode: "existing", editionId: "edition-1" },
      CATEGORIES.game,
    );

    expect(payload.editionId).toBe("edition-1");
    expect(payload.workId).toBeUndefined();
  });

  it("在已有作品下自己填一个新版本，带的是作品的编号", () => {
    const payload = buildPayload({ ...choosing, mode: "underWork" }, CATEGORIES.game);

    expect(payload.workId).toBe("work-1");
    expect(payload.editionId).toBeUndefined();
  });
});
