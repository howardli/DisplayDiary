import { describe, expect, it } from "vitest";
import {
  assignKeys,
  checkFields,
  composeTemplate,
  isChoice,
  type OwnField,
  type OwnFieldInput,
  type TemplateFieldsInput,
} from "./fields.ts";
import { parseLayer } from "./validation.ts";
import { BUILT_IN } from "./built-in.ts";
import { findField, editionSummary, layerFields, subtitleLabel } from "./values.ts";
import { type Layer, type TemplateDef, hasEditionFields } from "./definition.ts";

// 表单交上来的一个字段，默认是最普通的文本
const field = (overrides: Partial<OwnFieldInput> & { layer: Layer }): OwnFieldInput => ({
  label: "字段",
  kind: "text",
  required: false,
  options: [],
  ...overrides,
});
const input = (fields: OwnFieldInput[], hasFormat = false): TemplateFieldsInput => ({
  hasFormat,
  fields,
  suggestedTags: [],
});
// 存好的字段：键是固定的，方便断言
const stored = (key: string, overrides: Partial<OwnFieldInput> & { layer: Layer }): OwnField =>
  ({
    required: false,
    options: [],
    ...overrides,
    key,
  }) as OwnField;

const KEYS = ["f_00000001", "f_00000002", "f_00000003", "f_00000004"];

describe("字段合不合规", () => {
  it("通过时给出规范化的字段：候选项只留给单选多选，形态只留给区分形态的模板的藏品层", () => {
    const result = checkFields(
      input([
        field({ layer: "work", label: "角色", options: ["不该留着"] }),
        field({ layer: "item", label: "成色", kind: "select", options: ["全新", "开盒"] }),
        // 这个模板不区分形态，写了形态也不算
        field({ layer: "item", label: "说明", format: "digital" }),
        field({ layer: "edition", label: "版次" }),
      ]),
    );
    expect(result).toEqual({
      ok: true,
      value: [
        { layer: "work", label: "角色", kind: "text", required: false, options: [], key: undefined, format: undefined },
        { layer: "item", label: "成色", kind: "select", required: false, options: ["全新", "开盒"], key: undefined, format: undefined },
        { layer: "item", label: "说明", kind: "text", required: false, options: [], key: undefined, format: undefined },
        { layer: "edition", label: "版次", kind: "text", required: false, options: [], key: undefined, format: undefined },
      ],
    });
  });

  it("区分形态的模板里，藏品层的字段可以只给一种形态用；别的层不行", () => {
    const result = checkFields(
      input(
        [
          field({ layer: "item", label: "账号", format: "digital" }),
          field({ layer: "edition", label: "版次", format: "physical" }),
        ],
        true,
      ),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value[0].format).toBe("digital");
      expect(result.value[1].format).toBeUndefined();
    }
  });

  it("单选和多选至少要一个候选项，候选项不能重复", () => {
    const empty = checkFields(input([field({ layer: "item", kind: "select" })]));
    expect(empty).toEqual({ ok: false, errors: { "0.options": "单选和多选至少要有一个候选项" } });

    const repeated = checkFields(
      input([field({ layer: "item", kind: "multiselect", options: ["红", "红"] })]),
    );
    expect(repeated).toEqual({ ok: false, errors: { "0.options": "候选项有重复的" } });
  });

  it("同一层里名字不能重复，不分大小写；不同层可以重名", () => {
    const result = checkFields(
      input([
        field({ layer: "work", label: "版本" }),
        field({ layer: "work", label: " 版本 " }),
        field({ layer: "edition", label: "版本" }),
        field({ layer: "work", label: "Scale" }),
        field({ layer: "work", label: "scale" }),
      ]),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(["1.label", "4.label"]);
      expect(result.errors["1.label"]).toContain("基本信息里已经有一个叫“版本”的字段了");
    }
  });

  it("名称、标题、入手日期、失去日期、备注每个模板都有，自己加的字段不能叫这个名字，自建的模板也不行", () => {
    for (const label of ["名称", "标题", "入手日期", "失去日期", "备注", " 入手日期 "]) {
      const result = checkFields(input([field({ layer: "work", label })]));
      expect(result.ok, label).toBe(false);
      if (!result.ok) expect(result.errors["0.label"], label).toContain("每个模板都有");
    }
    // 自带的模板上也是一样
    expect(
      checkFields(input([field({ layer: "item", label: "失去日期" })]), { builtIn: BUILT_IN.book }).ok,
    ).toBe(false);
    // 名字相近的不受影响
    expect(checkFields(input([field({ layer: "item", label: "入手价格" })])).ok).toBe(true);
  });

  it("自带的模板只能在藏品上加字段", () => {
    const result = checkFields(
      input([
        field({ layer: "edition", label: "开本" }),
        field({ layer: "work", label: "系列" }),
        field({ layer: "item", label: "书衣状态", kind: "select", options: ["完好"] }),
      ]),
      { builtIn: BUILT_IN.book },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors["0.layer"]).toContain("只能在藏品上加字段");
      expect(result.errors["1.layer"]).toContain("只能在藏品上加字段");
      expect(result.errors["2"]).toBeUndefined();
    }
    // 自带的模板在藏品层已经没有字段了，所以以前重名的“成色”“签名或题词”现在可以自己加
    const now = checkFields(
      input([field({ layer: "item", label: "成色" }), field({ layer: "item", label: " 签名或题词 " })]),
      { builtIn: BUILT_IN.book },
    );
    expect(now.ok).toBe(true);
  });

  it("自带的藏品层字段里已有的名字不能再加，两种形态里的都算", () => {
    // 自带的三个模板在藏品层没有字段，这里拿一个带着的来测
    const builtIn: TemplateDef = {
      ...BUILT_IN.book,
      item: {
        physical: [{ key: "condition", label: "成色", kind: "select", options: [{ value: "new", label: "全新" }] }],
        digital: [{ key: "account", label: "账号", kind: "text" }],
      },
    };
    const result = checkFields(
      input([field({ layer: "item", label: "成色" }), field({ layer: "item", label: " 账号 " })]),
      { builtIn },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors["0.label"]).toContain("自带的字段里已经有“成色”了");
      expect(result.errors["1.label"]).toContain("自带的字段里已经有“账号”了");
    }
  });

  it("存过的字段不改类型和所在的层；不认识的键不留着", () => {
    const previous = [
      stored(KEYS[0], { layer: "item", label: "书衣", kind: "select", options: ["完好"] }),
      stored(KEYS[1], { layer: "work", label: "系列", kind: "text" }),
    ];
    const result = checkFields(
      input([
        // 类型变了
        field({ key: KEYS[0], layer: "item", label: "书衣", kind: "text", options: [] }),
        // 层变了
        field({ key: KEYS[1], layer: "edition", label: "系列", kind: "text" }),
        // 这个键不是这个模板的
        field({ key: "f_deadbeef", layer: "item", label: "别的", kind: "text" }),
      ]),
      { previous },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors["0.kind"]).toContain("类型存过之后就不能改了");
      expect(result.errors["1.layer"]).toContain("记在哪一层存过之后就不能改了");
    }

    // 名字、必不必填、候选项都可以改，键跟着走
    const edited = checkFields(
      input([
        field({
          key: KEYS[0],
          layer: "item",
          label: "书衣的状态",
          kind: "select",
          required: true,
          options: ["完好", "磨损"],
        }),
        field({ key: "f_deadbeef", layer: "item", label: "别的", kind: "text" }),
      ]),
      { previous },
    );
    expect(edited.ok).toBe(true);
    if (edited.ok) {
      expect(edited.value[0]).toMatchObject({ key: KEYS[0], label: "书衣的状态", required: true });
      expect(edited.value[1].key).toBeUndefined();
    }
  });

  it("同一个字段交了两遍会被拦下来", () => {
    const previous = [stored(KEYS[0], { layer: "item", label: "书衣", kind: "text" })];
    const result = checkFields(
      input([
        field({ key: KEYS[0], layer: "item", label: "书衣", kind: "text" }),
        field({ key: KEYS[0], layer: "item", label: "书衣", kind: "text" }),
      ]),
      { previous },
    );
    expect(result).toEqual({ ok: false, errors: { "1.label": "这个字段重复了" } });
  });
});

describe("给字段配键", () => {
  it("没有键的补上，已有的不变；随机出来撞上了就重来", () => {
    const drafts = [
      { key: "f_00000001", layer: "item" as const, label: "甲", kind: "text" as const, required: false, options: [] },
      { key: undefined, layer: "item" as const, label: "乙", kind: "text" as const, required: false, options: [] },
      { key: undefined, layer: "item" as const, label: "丙", kind: "text" as const, required: false, options: [] },
    ];
    // random 给出的是 8 位十六进制。第一次随机出来和已有的撞上，第二次才给出新的
    const keys = ["00000001", "00000002", "00000003"];
    const result = assignKeys(drafts, () => keys.shift()!);
    expect(result.map((field) => field.key)).toEqual([
      "f_00000001",
      "f_00000002",
      "f_00000003",
    ]);
  });
});

describe("自带字段和自己加的字段合成一个模板", () => {
  it("版本层空着的自建模板：副标题用作品层的，版本层算没有要填的东西", () => {
    const fields: OwnField[] = [
      stored(KEYS[0], { layer: "work", label: "角色", kind: "text", required: true }),
      stored(KEYS[1], { layer: "work", label: "厂商", kind: "select", options: ["Good Smile", "ALTER"] }),
      stored(KEYS[2], { layer: "item", label: "开盒了吗", kind: "boolean" }),
    ];
    const def = composeTemplate({
      id: "t-figure",
      label: "手办",
      hasFormat: false,
      fields,
      suggestedTags: ["想买"],
    });

    expect(def).toMatchObject({
      id: "t-figure",
      label: "手办",
      hasFormat: false,
      hasEdition: true,
      suggestedTags: ["想买"],
    });
    expect(def.work.map((f) => f.key)).toEqual([KEYS[0], KEYS[1]]);
    expect(def.edition).toEqual([]);
    expect(def.item).toEqual([expect.objectContaining({ key: KEYS[2] })]);
    // 藏品层的字段不进副标题；作品层的进来
    expect(def.subtitleLayer).toBe("work");
    expect(def.subtitle).toEqual([KEYS[0], KEYS[1]]);
    expect(def.badges).toEqual([]);
    expect(def.preference).toEqual([]);
    // 自己建的模板没有说哪个字段是“谁做的”，卡片上没有署名
    expect(def.byline).toBeUndefined();
    expect(hasEditionFields(def)).toBe(false);
  });

  it("版本层有字段的：第一个单选或多选当角标，其余的进副标题，“是否”不进；单选多选还给版本排序用", () => {
    const fields: OwnField[] = [
      stored(KEYS[0], { layer: "work", label: "导演", kind: "text" }),
      stored(KEYS[1], { layer: "edition", label: "介质", kind: "select", options: ["蓝光", "4K"] }),
      stored(KEYS[2], { layer: "edition", label: "发行年份", kind: "number" }),
      stored(KEYS[3], { layer: "edition", label: "限定", kind: "boolean" }),
      stored("f_00000005", { layer: "edition", label: "发行商", kind: "multiselect", options: ["A", "B"] }),
    ];
    const def = composeTemplate({
      id: "t-movie",
      label: "电影",
      hasFormat: false,
      fields,
      suggestedTags: [],
    });

    expect(def.badges).toEqual([KEYS[1]]);
    expect(def.subtitle).toEqual([KEYS[2], "f_00000005"]);
    expect(def.subtitleLayer).toBe("edition");
    expect(def.preference).toEqual([KEYS[1], "f_00000005"]);
    expect(hasEditionFields(def)).toBe(true);
    // 副标题里没有角标那个字段；“是否”那个字段也不在
    expect(subtitleLabel(def, {}, { [KEYS[1]]: "蓝光", [KEYS[2]]: 2024, [KEYS[3]]: true })).toBe("2024");
    // 合在一起才是一个版本的说明
    expect(
      editionSummary(def, { [KEYS[1]]: "蓝光", [KEYS[2]]: 2024, [KEYS[3]]: true }),
    ).toBe("蓝光 · 2024");
  });

  it("自带的模板往上加的跟在自带字段后面，两种形态的藏品层都带上；角标、条码沿用自带的，常用标签合在一起", () => {
    const def = composeTemplate({
      id: "book",
      label: "书籍",
      base: BUILT_IN.book,
      hasFormat: true,
      fields: [stored(KEYS[0], { layer: "item", label: "书衣状态", kind: "select", options: ["完好", "磨损"] })],
      suggestedTags: ["想买", "想读"],
    });

    expect(def.work).toEqual(BUILT_IN.book.work);
    expect(def.edition).toEqual(BUILT_IN.book.edition);
    expect(layerFields(def, "edition").map((f) => f.key)).toEqual(
      layerFields(BUILT_IN.book, "edition").map((f) => f.key),
    );
    const item = def.item as { physical: typeof def.work; digital: typeof def.work };
    const builtInItem = BUILT_IN.book.item as { physical: typeof def.work; digital: typeof def.work };
    expect(item.physical.map((f) => f.key)).toEqual([
      ...builtInItem.physical.map((f) => f.key),
      KEYS[0],
    ]);
    expect(item.digital.map((f) => f.key)).toEqual([
      ...builtInItem.digital.map((f) => f.key),
      KEYS[0],
    ]);
    expect(def.badges).toEqual(BUILT_IN.book.badges);
    expect(def.subtitle).toEqual(BUILT_IN.book.subtitle);
    // 署名沿用自带的（书的作者）；自己往作品层加的字段不算署名
    expect(def.byline).toEqual(BUILT_IN.book.byline);
    expect(def.hint).toBe(BUILT_IN.book.hint);
    // 重复的不重复列
    expect(def.suggestedTags).toEqual(["想读", "在读", "已读", "想买"]);
  });

  it("区分形态的自建模板：藏品层第一项固定是形态，其余字段按“给哪种形态用”分到两套里", () => {
    const fields: OwnField[] = [
      stored(KEYS[0], { layer: "item", label: "说明" }),
      stored(KEYS[1], { layer: "item", label: " scratches", format: "physical" }),
      stored(KEYS[2], { layer: "item", label: "账号", format: "digital" }),
    ];
    const def = composeTemplate({
      id: "t-x",
      label: "X",
      hasFormat: true,
      fields,
      suggestedTags: [],
    });

    expect(layerFields(def, "edition")).toEqual([]);
    expect(layerFields(def, "item", "physical").map((f) => f.key)).toEqual(["format", KEYS[0], KEYS[1]]);
    expect(layerFields(def, "item", "digital").map((f) => f.key)).toEqual(["format", KEYS[0], KEYS[2]]);
    const item = def.item as { physical: { key: string }[]; digital: { key: string }[] };
    expect(item.physical.map((f) => f.key)).toEqual([KEYS[0], KEYS[1]]);
    expect(item.digital.map((f) => f.key)).toEqual([KEYS[0], KEYS[2]]);
  });
});

describe("合成出来的字段能直接交给表单和校验", () => {
  const year = stored(KEYS[0], { layer: "edition", label: "发行年份", kind: "number" });
  const store = stored(KEYS[1], { layer: "edition", label: "商店", kind: "select", options: ["Steam", "GOG"] });
  const character = stored(KEYS[2], { layer: "work", label: "角色", kind: "text", required: true });
  const def = composeTemplate({
    id: "t",
    label: "测试",
    hasFormat: false,
    fields: [year, store, character],
    suggestedTags: [],
  });

  it("自己加的单选和多选：候选项是名字，也允许自己填，能进筛选栏", () => {
    const field = findField(def, "edition", KEYS[1]);
    expect(isChoice({ kind: field!.kind })).toBe(true);
    expect(field).toMatchObject({
      label: "商店",
      allowCustom: true,
      filterable: true,
      options: [
        { value: "Steam", label: "Steam" },
        { value: "GOG", label: "GOG" },
      ],
    });
    // 文本字段不能筛选
    expect(findField(def, "edition", KEYS[0])?.filterable).toBeUndefined();
  });

  it("数字能传字符串，候选项以外的值也收", () => {
    expect(parseLayer({ [KEYS[0]]: " 2017 ", [KEYS[1]]: "Epic" }, def, "edition")).toEqual({
      ok: true,
      value: { [KEYS[0]]: 2017, [KEYS[1]]: "Epic" },
    });
  });

  it("必填的字段没填会报错，错误里写的是字段的名字", () => {
    const result = parseLayer({}, def, "work");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[KEYS[2]]).toContain("角色是必填的");
  });
});
