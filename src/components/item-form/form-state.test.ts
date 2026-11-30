import { describe, expect, it } from "vitest";
import { BUILT_IN, FREE_TEMPLATE } from "@/lib/templates/registry";
import {
  buildPayload,
  carryCode,
  emptyState,
  toFormState,
  type FormInitial,
  type FormState,
} from "./form-state";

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
  ...emptyState("book", BUILT_IN.book),
  edition: { format: "physical", isbn: code },
});

describe("换类别时带着扫到的条码", () => {
  it("从自由添加换成书籍：条码从补充信息挪进 ISBN 一栏，别的行留着", () => {
    const next = carryCode(
      freeWithCode("9780306406157"),
      emptyState("book", BUILT_IN.book),
      FREE_TEMPLATE,
      BUILT_IN.book,
    );
    expect(next.edition).toEqual({ format: "physical", isbn: "9780306406157" });
    expect(next.custom).toEqual([{ name: "材质", value: "纸" }]);
  });

  it("从书籍换成自由添加：ISBN 挪回补充信息", () => {
    const next = carryCode(
      bookWithCode("9780306406157"),
      emptyState("other"),
      BUILT_IN.book,
      FREE_TEMPLATE,
    );
    expect(next.custom).toEqual([{ name: "条码", value: "9780306406157" }]);
  });

  it("从书籍换成唱片：号码挪进唱片的“条码”一栏", () => {
    const next = carryCode(
      bookWithCode("9780306406157"),
      emptyState("music", BUILT_IN.music),
      BUILT_IN.book,
      BUILT_IN.music,
    );
    expect(next.edition.isbn).toBeUndefined();
    expect(next.edition.barcode).toBe("9780306406157");
    expect(next.custom).toEqual([]);
  });

  it("没有条码就原样交回去", () => {
    const plain = emptyState("book", BUILT_IN.book);
    expect(carryCode(emptyState("other"), plain, FREE_TEMPLATE, BUILT_IN.book)).toBe(plain);
  });
});

describe("提交的内容里带哪个编号", () => {
  // 一个游戏的作品已经选好，正在挑是哪个版本
  const choosing: FormState = {
    ...emptyState("game", BUILT_IN.game),
    mode: "pickVersion",
    title: "The Witcher 3: Wild Hunt",
    workId: "work-1",
    versionCount: 6,
  };

  it("还在挑版本时带上作品的编号、不带版本的编号：服务器会当成在它下面新增版本去校验，不会新建出重复的作品", () => {
    const payload = buildPayload(choosing, BUILT_IN.game);

    expect(payload.workId).toBe("work-1");
    expect(payload.editionId).toBeUndefined();
  });

  it("选好了版本就只带版本的编号", () => {
    const payload = buildPayload(
      { ...choosing, mode: "existing", editionId: "edition-1" },
      BUILT_IN.game,
    );

    expect(payload.editionId).toBe("edition-1");
    expect(payload.workId).toBeUndefined();
  });

  it("在已有作品下自己填一个新版本，带的是作品的编号", () => {
    const payload = buildPayload({ ...choosing, mode: "underWork" }, BUILT_IN.game);

    expect(payload.workId).toBe("work-1");
    expect(payload.editionId).toBeUndefined();
  });
});

describe("表单一打开时的形态", () => {
  // 唱片的默认版本：什么都不填
  const album: FormInitial = {
    category: "music",
    mode: "existing",
    title: "范特西",
    editionId: "edition-1",
    workId: "work-1",
    work: { artist: "周杰伦" },
    workAliases: [],
    edition: {},
    item: {},
    tags: [],
    relations: [],
    photos: [],
    common: {},
  };

  it("选用没带形态的现成版本时不替它选：空着，由录入的人决定", () => {
    expect(toFormState(album, BUILT_IN.music).edition).toEqual({});
  });

  it("现成的版本自己带着形态，照它的来", () => {
    const digital = { ...album, edition: { format: "digital" } };
    expect(toFormState(digital, BUILT_IN.music).edition).toEqual({ format: "digital" });
  });

  it("自己填版本时（新建，或者在已有作品下新增）默认先选实体", () => {
    const fresh = { ...album, mode: "new" as const, editionId: undefined, workId: undefined };
    expect(toFormState(fresh, BUILT_IN.music).edition).toEqual({ format: "physical" });
    expect(toFormState({ ...fresh, mode: "underWork" }, BUILT_IN.music).edition).toEqual({
      format: "physical",
    });
  });
});

describe("提交的日期是规范的写法", () => {
  // 一个新录的游戏：按回车提交时输入框还没失焦，日期可能还是随手写的那一种
  const game: FormState = {
    ...emptyState("game", BUILT_IN.game),
    title: "塞尔达传说 王国之泪",
    edition: { format: "physical", platform: ["switch"], releaseDate: "2017/3/3" },
    common: { ...emptyState("game").common, acquiredAt: "2023年5月" },
  };

  it("入手日期和模板里的日期都规范成 2019、2019-10、2019-10-05 这几种", () => {
    const payload = buildPayload(game, BUILT_IN.game);

    expect(payload.acquiredAt).toBe("2023-05");
    expect(payload.edition?.releaseDate).toBe("2017-03-03");
  });

  it("只写年和年月的照原样留着，不补成完整的日子", () => {
    const payload = buildPayload(
      {
        ...game,
        edition: { ...game.edition, releaseDate: "2017-3" },
        common: { ...game.common, acquiredAt: "2023" },
      },
      BUILT_IN.game,
    );

    expect(payload.acquiredAt).toBe("2023");
    expect(payload.edition?.releaseDate).toBe("2017-03");
  });

  it("读不出来的照原样交上去，由服务器报错；空着就是不传", () => {
    const payload = buildPayload(
      { ...game, common: { ...game.common, acquiredAt: "去年 " } },
      BUILT_IN.game,
    );
    expect(payload.acquiredAt).toBe("去年");

    const blank = buildPayload(
      { ...game, common: { ...game.common, acquiredAt: "  " } },
      BUILT_IN.game,
    );
    expect(blank.acquiredAt).toBeUndefined();
  });

  it("不是日期的字段不去动它", () => {
    const payload = buildPayload(
      { ...game, edition: { ...game.edition, barcode: "2017/3" } },
      BUILT_IN.game,
    );
    expect(payload.edition?.barcode).toBe("2017/3");
  });
});
