import { describe, expect, it } from "vitest";
import { parseLayer } from "./validation.ts";
import { BUILT_IN, BUILT_IN_LIST, FREE_TEMPLATE } from "./built-in.ts";
import type { TemplateDef, Format, Layer } from "./definition.ts";

// 每个类别里，除了形态以外必须有值的字段：一个都没有。自带的模板里，作品和版本上没有一个是必填的：
// 必须写的只有名字，作者、艺术家、平台、媒体格式这些想填再填。
function requiredKeys(category: TemplateDef, layer: Layer): string[] {
  return layer === "edition" && category.hasFormat ? ["format"] : [];
}

// 必填字段在测试里填的样例值，其余必填项都填“测试值”。
const SAMPLE_VALUES: Record<string, unknown> = {
  format: "physical",
  discFormat: "blu-ray",
};

describe("按类别校验字段取值", () => {
  for (const category of [...BUILT_IN_LIST, FREE_TEMPLATE]) {
    it(`${category.label}：每个模板都遵守同一套规则`, () => {
      for (const layer of ["work", "edition", "item"] as const) {
        if (layer !== "item" && !category.hasEdition) continue;
        const format: Format | undefined = category.hasFormat ? "physical" : undefined;

        // 什么都没填：只有必填项报错
        const empty = parseLayer({}, category, layer, format);
        const required = requiredKeys(category, layer);
        if (required.length === 0) {
          expect(empty, `${layer}`).toEqual({ ok: true, value: {} });
        } else {
          expect(empty.ok, `${layer}`).toBe(false);
          if (!empty.ok) {
            expect(Object.keys(empty.errors).sort(), `${layer}`).toEqual([...required].sort());
            for (const message of Object.values(empty.errors)) {
              expect(message).toContain("必填");
            }
          }
        }

        // 必填项都填上之后通过，并且保留这些值
        const filled: Record<string, unknown> = {};
        for (const key of required) {
          filled[key] = structuredClone(SAMPLE_VALUES[key] ?? "测试值");
        }
        const result = parseLayer(filled, category, layer, format);
        expect(result.ok, `${layer}: ${JSON.stringify(result)}`).toBe(true);
        if (result.ok) {
          for (const key of required) {
            expect(result.value[key], `${layer}.${key}`).toEqual(filled[key]);
          }
        }
      }
    });
  }

  it("自带的模板里，作者、艺术家、平台、媒体格式不再是必填的：只有形态要选", () => {
    for (const category of BUILT_IN_LIST) {
      expect(parseLayer({}, category, "work"), category.id).toEqual({ ok: true, value: {} });
      expect(parseLayer({}, category, "edition"), category.id).toEqual({
        ok: false,
        errors: { format: "形态是必填的" },
      });
      const physical = parseLayer({ format: "physical" }, category, "edition", "physical");
      expect(physical, category.id).toEqual({ ok: true, value: { format: "physical" } });
    }
  });

  it("自由添加只有藏品层：作品层和版本层不收任何字段，藏品层也没有自带的字段", () => {
    const free = FREE_TEMPLATE;
    expect(parseLayer({ author: "x" }, free, "work")).toEqual({ ok: true, value: {} });
    expect(parseLayer({ format: "digital" }, free, "edition")).toEqual({ ok: true, value: {} });
    // 藏品层也没有自带的字段：想记的都在备注里，那是藏品自己的列，不经过这儿。
    // 以前扫到却没查到的条码记在藏品的“条码”上，扫码去掉以后这一栏也不收了
    expect(parseLayer({ madeOn: "2025-03-15" }, free, "item")).toEqual({ ok: true, value: {} });
    expect(parseLayer({ barcode: " 4988-0012-3456 " }, free, "item")).toEqual({ ok: true, value: {} });
    // 以前存的“自己补充的信息”也是一样：迁移时已经并进备注了，这里不留
    const legacy = parseLayer({ custom: [{ name: "材质", value: "银" }] }, free, "item");
    expect(legacy).toEqual({ ok: true, value: {} });
  });
});

describe("取值的规范化", () => {
  const game = BUILT_IN.game;

  it("空字符串、null、空数组都当作没填，没定义的键会被丢掉", () => {
    const result = parseLayer(
      {
        format: "physical",
        platform: ["switch"],
        editionName: "",
        region: null,
        barcode: "   ",
        releaseDate: undefined,
        notAField: "x",
      },
      game,
      "edition",
      "physical",
    );
    expect(result).toEqual({
      ok: true,
      value: { format: "physical", platform: ["switch"] },
    });
  });

  it("多选字段里的重复项会被自动去重", () => {
    const result = parseLayer(
      { format: "physical", platform: ["ps5", "ps5", "switch"] },
      game,
      "edition",
      "physical",
    );
    expect(result).toEqual({
      ok: true,
      value: { format: "physical", platform: ["ps5", "switch"] },
    });
  });

  it("数字可以传字符串，前后空白和大小写会规范化", () => {
    const result = parseLayer(
      { author: "  某作者  ", firstReleaseYear: "2017" },
      BUILT_IN.book,
      "work",
    );
    expect(result).toEqual({ ok: true, value: { author: "某作者" } });

    const work = parseLayer(
      { firstReleaseYear: " 2017 " },
      BUILT_IN.game,
      "work",
    );
    expect(work).toEqual({ ok: true, value: { firstReleaseYear: 2017 } });
  });

  it("数字字段收到文字时报错，不悄悄变成 0", () => {
    const result = parseLayer({ firstReleaseYear: "很久以前" }, BUILT_IN.game, "work");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.firstReleaseYear).toContain("数字");
  });

  it("日期可以只写到年、年月或年月日，照写的留下，不补成完整的日子", () => {
    const required = { format: "physical", platform: ["ps5"] };
    const edition = (releaseDate: string) =>
      parseLayer({ ...required, releaseDate }, game, "edition", "physical");

    expect(edition("2024-05-01")).toEqual({
      ok: true,
      value: { ...required, releaseDate: "2024-05-01" },
    });
    expect(edition("2024-05")).toEqual({ ok: true, value: { ...required, releaseDate: "2024-05" } });
    expect(edition("2024")).toEqual({ ok: true, value: { ...required, releaseDate: "2024" } });
  });

  it("别的写法和月份、日子不对的日期都会被拦下，提示里说了可以怎么写", () => {
    const required = { format: "physical", platform: ["ps5"] };
    // 2024/5/1、2024-5 不认：日期是从面板上选出来的，只有规范的那一种写法
    for (const releaseDate of ["2024/5/1", "2024-5", "2024-13", "2023-02-29", "去年"]) {
      const bad = parseLayer({ ...required, releaseDate }, game, "edition", "physical");
      expect(bad.ok, releaseDate).toBe(false);
      if (!bad.ok) {
        expect(bad.errors.releaseDate).toContain("发行日期");
        expect(bad.errors.releaseDate).toContain("2019-10-05");
      }
    }
  });

  it("必填的日期字段没填时说的是“必填”", () => {
    const requiredDate: TemplateDef = {
      ...FREE_TEMPLATE,
      hasEdition: true,
      edition: [{ key: "when", label: "发售日期", kind: "date", required: true }],
    };
    const empty = parseLayer({}, requiredDate, "edition");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.errors.when).toBe("发售日期是必填的");

    const filled = parseLayer({ when: "2024-03" }, requiredDate, "edition");
    expect(filled).toEqual({ ok: true, value: { when: "2024-03" } });
  });

  it("布尔字段只接受 true 和 false", () => {
    // 自带的模板在藏品层没有字段，拿一个带“是否”字段的模板来测
    const template: TemplateDef = {
      ...FREE_TEMPLATE,
      item: [{ key: "opened", label: "开盒了吗", kind: "boolean" }],
    };
    const ok = parseLayer({ opened: false }, template, "item");
    expect(ok).toEqual({ ok: true, value: { opened: false } });
    const bad = parseLayer({ opened: "否" }, template, "item");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.opened).toBe("请选择开盒了吗");
  });

  it("传入的不是对象时，当作什么都没填", () => {
    expect(parseLayer("乱写的", game, "work")).toEqual({ ok: true, value: {} });
    expect(parseLayer(["a"], game, "work")).toEqual({ ok: true, value: {} });
    expect(parseLayer(null, game, "work")).toEqual({ ok: true, value: {} });
  });
});

describe("候选项", () => {
  it("有固定候选项的字段只接受候选项里的值", () => {
    const game = BUILT_IN.game;
    const bad = parseLayer(
      { format: "电子版", platform: ["ps5"] },
      game,
      "edition",
      "physical",
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.format).toContain("候选项");
  });

  it("允许自填的字段可以填候选项以外的值", () => {
    const result = parseLayer(
      { format: "physical", platform: ["ps5", "小霸王"] },
      BUILT_IN.game,
      "edition",
      "physical",
    );
    expect(result).toEqual({ ok: true, value: { format: "physical", platform: ["ps5", "小霸王"] } });
  });

  it("必填的多选至少选一项；选填的空着没关系", () => {
    // 自带的模板里没有必填的多选了，拿一个自己建的来测
    const template: TemplateDef = {
      ...FREE_TEMPLATE,
      hasEdition: true,
      edition: [
        { key: "colors", label: "颜色", kind: "multiselect", required: true, options: [{ value: "red", label: "红" }] },
      ],
    };
    const result = parseLayer({ colors: [] }, template, "edition");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.colors).toContain("必填");

    // 平台现在是选填的：空着就当没填
    const optional = parseLayer({ format: "physical", platform: [] }, BUILT_IN.game, "edition", "physical");
    expect(optional).toEqual({ ok: true, value: { format: "physical" } });
  });
});

describe("形态决定藏品层有哪些字段", () => {
  // 自带的模板在藏品层没有字段，这里拿一个自己往上加了字段的游戏模板来测
  const game: TemplateDef = {
    ...BUILT_IN.game,
    item: {
      physical: [{ key: "shelf", label: "放在哪个架子", kind: "text" }],
      digital: [{ key: "account", label: "账号", kind: "text" }],
    },
  };

  it("实体只收实体那一套字段，数字那一套会被丢掉", () => {
    const result = parseLayer({ shelf: "书房", account: "我" }, game, "item", "physical");
    expect(result).toEqual({ ok: true, value: { shelf: "书房" } });
  });

  it("数字只收数字那一套字段，实体那一套会被丢掉", () => {
    const result = parseLayer({ shelf: "书房", account: "我" }, game, "item", "digital");
    expect(result).toEqual({ ok: true, value: { account: "我" } });
  });

  it("自带的模板在藏品层什么都不收：以前的价格、新旧、商店这些键都被丢掉", () => {
    for (const category of BUILT_IN_LIST) {
      for (const format of ["physical", "digital"] as Format[]) {
        const result = parseLayer(
          { condition: "sealed", signed: "yes", store: "steam", account: "我", custom: [] },
          category,
          "item",
          format,
        );
        expect(result, `${category.id}.${format}`).toEqual({ ok: true, value: {} });
      }
    }
  });
});
