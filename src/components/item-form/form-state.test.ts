import { describe, expect, it } from "vitest";
import { BUILT_IN, FREE_TEMPLATE, type TemplateDef } from "@/lib/templates/registry";
import type { Attributes } from "@/lib/templates/validation";
import type { Source } from "@/lib/items/source";
import {
  baseOf,
  buildPayload,
  carryCode,
  emptyState,
  entryFields,
  initialForNew,
  toFormState,
  type FormInitial,
  type FormState,
} from "./form-state";
import type { EditionSuggestion } from "./suggestions";

// 一张自由的表单，藏品的“条码”一栏里记着一个扫到的条码
const freeWithCode = (code: string): FormState => ({
  ...emptyState("other"),
  item: { barcode: code },
});

// 一张书籍的表单，版本上记着 ISBN
const bookWithCode = (code: string): FormState => ({
  ...emptyState("book", BUILT_IN.book),
  edition: { format: "physical", isbn: code },
});

describe("表单上出哪些字段", () => {
  const keys = (template: TemplateDef, layer: "work" | "edition" | "item", format?: "physical" | "digital") =>
    entryFields(template, layer, format).map((field) => field.key);

  it("模板里有什么字段就出什么；形态是单独选的，不在其中", () => {
    // 自己录的和从目录里选中的用的是同一套字段
    expect(keys(BUILT_IN.book, "work")).toEqual(["author", "originalLanguage"]);
    expect(keys(BUILT_IN.book, "edition")).toEqual([
      "publisher",
      "translator",
      "language",
      "publishDate",
      "printing",
      "isbn",
      "binding",
    ]);
    expect(keys(BUILT_IN.game, "edition")).toEqual([
      "platform",
      "editionName",
      "region",
      "publisher",
      "releaseDate",
      "barcode",
      "storeId",
    ]);
    expect(keys(BUILT_IN.music, "work")).toEqual(["artist", "albumType", "firstReleaseYear", "genre"]);
    expect(keys(BUILT_IN.music, "edition")).toEqual([
      "mediaFormat",
      "editionName",
      "label",
      "catalogNo",
      "region",
      "pressing",
      "releaseDate",
      "barcode",
    ]);
    // 自带的模板在藏品层没有字段
    expect(keys(BUILT_IN.game, "item", "physical")).toEqual([]);
  });

  it("自己建的模板和自由添加也是有什么出什么", () => {
    const own: TemplateDef = {
      ...FREE_TEMPLATE,
      hasEdition: true,
      work: [{ key: "director", label: "导演", kind: "text" }],
      edition: [{ key: "year", label: "年份", kind: "number" }],
      item: [{ key: "f_1", label: "开盒了吗", kind: "boolean" }],
    };
    expect(keys(own, "work")).toEqual(["director"]);
    expect(keys(own, "edition")).toEqual(["year"]);
    expect(keys(own, "item")).toEqual(["f_1"]);
    expect(keys(FREE_TEMPLATE, "item")).toEqual(["barcode"]);
  });
});

describe("换类别时带着扫到的条码", () => {
  it("从自由添加换成书籍：条码从藏品的“条码”挪进版本上的 ISBN 一栏", () => {
    const next = carryCode(
      freeWithCode("9780306406157"),
      emptyState("book", BUILT_IN.book),
      FREE_TEMPLATE,
      BUILT_IN.book,
    );
    expect(next.edition).toEqual({ format: "physical", isbn: "9780306406157" });
    expect(next.item).toEqual({});
  });

  it("从书籍换成自由添加：ISBN 挪到藏品的“条码”上", () => {
    const next = carryCode(
      bookWithCode("9780306406157"),
      emptyState("other"),
      BUILT_IN.book,
      FREE_TEMPLATE,
    );
    expect(next.item).toEqual({ barcode: "9780306406157" });
    expect(next.edition).toEqual({});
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
    expect(next.item).toEqual({});
  });

  it("没有条码就原样交回去", () => {
    const plain = emptyState("book", BUILT_IN.book);
    expect(carryCode(emptyState("other"), plain, FREE_TEMPLATE, BUILT_IN.book)).toBe(plain);
    // 条码一栏里只有空白，也算没有
    expect(carryCode(freeWithCode("  "), plain, FREE_TEMPLATE, BUILT_IN.book)).toBe(plain);
  });

  it("换了类别之后没有地方放条码的，也不动", () => {
    // 一个没有条码字段的模板
    const none: TemplateDef = { ...FREE_TEMPLATE, item: [], barcodeKey: null };
    const plain = emptyState("other", none);
    expect(carryCode(freeWithCode("1234"), plain, FREE_TEMPLATE, none)).toBe(plain);
  });
});

describe("提交的备注", () => {
  const free = emptyState("other");
  const spoon: FormState = {
    ...free,
    title: "手作木勺",
    item: { barcode: "498800123456" },
    common: { ...free.common, notes: "  樟木，18 厘米\n自己做的  " },
  };

  it("去掉首尾的空白再交上去，中间的换行留着；它不进任何一层的字段", () => {
    const payload = buildPayload(spoon, FREE_TEMPLATE);
    expect(payload.notes).toBe("樟木，18 厘米\n自己做的");
    // 自由添加的藏品层只有条码
    expect(payload.item).toEqual({ barcode: "498800123456" });
  });

  it("空着、只有空白，就是不传", () => {
    const blank = buildPayload(
      { ...spoon, common: { ...spoon.common, notes: "  \n " } },
      FREE_TEMPLATE,
    );
    expect(blank.notes).toBeUndefined();
    const empty = buildPayload(free, FREE_TEMPLATE);
    expect(empty.notes).toBeUndefined();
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

  it("编辑时也带版本的编号：和原来的一样就是没换，不一样就是换到了别的版本上", () => {
    const payload = buildPayload(
      { ...choosing, mode: "edit", id: "item-1", editionId: "edition-2" },
      BUILT_IN.game,
    );

    expect(payload.id).toBe("item-1");
    expect(payload.editionId).toBe("edition-2");
    expect(payload.workId).toBeUndefined();
  });

  it("关联只在新建和编辑时带清单：挑版本、在已有的作品下填版本、选现成的版本时都不带，服务器就不动它", () => {
    const relations = [{ type: "sequel_of" as const, toWorkId: "work-2", toWorkTitle: "前作" }];
    expect(buildPayload({ ...choosing, relations }, BUILT_IN.game).relations).toBeUndefined();
    expect(buildPayload({ ...choosing, mode: "underWork", relations }, BUILT_IN.game).relations).toBeUndefined();
    expect(
      buildPayload({ ...choosing, mode: "existing", editionId: "edition-1", relations }, BUILT_IN.game).relations,
    ).toBeUndefined();
    expect(buildPayload({ ...choosing, mode: "edit", relations }, BUILT_IN.game).relations).toEqual([
      { type: "sequel_of", toWorkId: "work-2" },
    ]);
    expect(buildPayload({ ...emptyState("game", BUILT_IN.game), relations }, BUILT_IN.game).relations).toEqual([
      { type: "sequel_of", toWorkId: "work-2" },
    ]);
  });
});

describe("自己填版本时能照着填的底子", () => {
  // 联想里或挑版本时的一个版本，别的字段这里用不上
  const suggestion = (
    editionId: string,
    source: Source,
    editionAttributes: Attributes,
  ): EditionSuggestion => ({
    editionId,
    source,
    editionAttributes,
    workId: "work-1",
    workTitle: "The Witcher 3: Wild Hunt",
    workAttributes: {},
    workChineseName: null,
    workAliases: [],
    templateId: "game",
    templateName: "游戏",
    summary: "",
    itemCount: 0,
    latestItemId: null,
    coverMediaId: null,
    ownCoverMediaId: null,
    siblings: 2,
    workCoverMediaId: null,
    workSource: "catalog",
  });

  it("一个可以选的版本当底子：只取编号、来源和它自己的资料", () => {
    expect(baseOf(suggestion("edition-1", "catalog", { format: "physical", platform: ["ps5"] }))).toEqual({
      editionId: "edition-1",
      source: "catalog",
      attributes: { format: "physical", platform: ["ps5"] },
    });
  });

  it("页面读好的版本清单，打开表单时就是底子；一开始没照着谁", () => {
    const editions = [
      suggestion("edition-1", "catalog", {}),
      suggestion("edition-2", "own", {}),
    ];
    const state = toFormState(
      { ...initialForNew("game"), mode: "pickVersion", workId: "work-1", editions },
      BUILT_IN.game,
    );
    expect(state.bases.map((base) => base.editionId)).toEqual(["edition-1", "edition-2"]);
    expect(state.bases.map((base) => base.source)).toEqual(["catalog", "own"]);
    expect(state.baseId).toBeNull();
  });
});

describe("表单一打开时的形态", () => {
  // 从文件导入、没带说明的唱片版本：什么都不填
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

describe("提交的日期照选的原样交上去", () => {
  const game: FormState = {
    ...emptyState("game", BUILT_IN.game),
    title: "塞尔达传说 王国之泪",
    edition: { format: "physical", platform: ["switch"], releaseDate: "2017" },
    common: { ...emptyState("game").common, acquiredAt: "2023-05" },
  };

  it("只选到年、年月的，不会被补成完整的日子", () => {
    const payload = buildPayload(game, BUILT_IN.game);

    expect(payload.acquiredAt).toBe("2023-05");
    expect(payload.edition?.releaseDate).toBe("2017");
  });

  it("空着就是不传", () => {
    const blank = buildPayload(
      { ...game, common: { ...game.common, acquiredAt: "" } },
      BUILT_IN.game,
    );
    expect(blank.acquiredAt).toBeUndefined();
  });
});
