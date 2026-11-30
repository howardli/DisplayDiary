import { describe, expect, it } from "vitest";
import {
  BUILT_IN,
  BUILT_IN_LIST,
  CUSTOM_KEY,
  FREE_TEMPLATE,
  type TemplateDef,
  type Format,
  type Layer,
} from "./registry";
import { parseLayer } from "./validation";

// 每个类别里，除了形态以外必须有值的字段，按层归类。
const requiredByCategory: Partial<Record<string, Partial<Record<Layer, string[]>>>> = {
  game: { edition: ["platform"] },
  music: { work: ["artist"], edition: ["mediaFormat"] },
  book: { work: ["author"] },
};

function requiredKeys(category: TemplateDef, layer: Layer): string[] {
  if (layer !== "edition") return requiredByCategory[category.id]?.[layer] ?? [];
  return [
    ...(category.hasFormat ? ["format"] : []),
    ...(requiredByCategory[category.id]?.edition ?? []),
  ];
}

// 必填字段在测试里填的样例值，其余必填项都填“测试值”。
const SAMPLE_VALUES: Record<string, unknown> = {
  format: "physical",
  platform: ["ps5"],
  mediaFormat: "cd",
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

  it("自由添加只有藏品层，作品层和版本层不收任何字段", () => {
    const free = FREE_TEMPLATE;
    expect(parseLayer({ author: "x" }, free, "work")).toEqual({ ok: true, value: {} });
    expect(parseLayer({ format: "digital" }, free, "edition")).toEqual({ ok: true, value: {} });
    // 自由添加没有自己的字段，信息都在自己补充的那一份里
    const item = parseLayer({ madeOn: "2025-03-15" }, free, "item");
    expect(item).toEqual({ ok: true, value: {} });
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

  it("日期可以只写到年、年月或年月日，写法宽松，存下来是规范的那一种", () => {
    const required = { format: "physical", platform: ["ps5"] };
    const edition = (releaseDate: string) =>
      parseLayer({ ...required, releaseDate }, game, "edition", "physical");

    expect(edition("2024-05-01")).toEqual({
      ok: true,
      value: { ...required, releaseDate: "2024-05-01" },
    });
    // 年月日之间隔着什么不讲究，个位数前面补零
    expect(edition("2024/5/1")).toEqual({
      ok: true,
      value: { ...required, releaseDate: "2024-05-01" },
    });
    // 只写到年月、只写到年的，不补成完整的日子
    expect(edition("2024-5")).toEqual({ ok: true, value: { ...required, releaseDate: "2024-05" } });
    expect(edition("2024")).toEqual({ ok: true, value: { ...required, releaseDate: "2024" } });
  });

  it("月份、日子不对的日期会被拦下，提示里说了可以怎么写", () => {
    const required = { format: "physical", platform: ["ps5"] };
    for (const releaseDate of ["2024-13", "2023-02-29", "去年"]) {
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

    const filled = parseLayer({ when: "2024年3月" }, requiredDate, "edition");
    expect(filled).toEqual({ ok: true, value: { when: "2024-03" } });
  });

  it("布尔字段只接受 true 和 false", () => {
    const game = BUILT_IN.game;
    const ok = parseLayer({ codesUnused: false }, game, "item", "physical");
    expect(ok).toEqual({ ok: true, value: { codesUnused: false } });
    const bad = parseLayer({ codesUnused: "否" }, game, "item", "physical");
    expect(bad.ok).toBe(false);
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

  it("多选至少选一项", () => {
    const result = parseLayer(
      { format: "physical", platform: [] },
      BUILT_IN.game,
      "edition",
      "physical",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.platform).toContain("必填");
  });
});

describe("形态决定藏品层有哪些字段", () => {
  const game = BUILT_IN.game;

  it("实体可以填成色，数字那一套字段会被丢掉", () => {
    const result = parseLayer(
      { condition: "sealed", store: "steam" },
      game,
      "item",
      "physical",
    );
    expect(result).toEqual({ ok: true, value: { condition: "sealed" } });
  });

  it("数字可以填商店和账号，实体那一套字段会被丢掉", () => {
    const result = parseLayer(
      { condition: "sealed", store: "steam", account: "我" },
      game,
      "item",
      "digital",
    );
    expect(result).toEqual({
      ok: true,
      value: { store: "steam", account: "我" },
    });
  });
});

describe("自定义的名称和值", () => {
  const free = FREE_TEMPLATE;

  it("名称和内容都空着的行会被丢掉", () => {
    const result = parseLayer(
      { [CUSTOM_KEY]: [{ name: "材质", value: "银" }, { name: "  ", value: "" }, {}] },
      free,
      "item",
    );
    expect(result).toEqual({
      ok: true,
      value: { [CUSTOM_KEY]: [{ name: "材质", value: "银" }] },
    });
  });

  it("只填了名称的行会提示补上内容", () => {
    const result = parseLayer(
      { [CUSTOM_KEY]: [{ name: "材质", value: "" }] },
      free,
      "item",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[`${CUSTOM_KEY}.0.value`]).toContain("内容");
  });

  it("最多 50 条", () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ name: `n${i}`, value: "v" }));
    const result = parseLayer({ [CUSTOM_KEY]: rows }, free, "item");
    expect(result.ok).toBe(false);
  });

  it("标品也可以补充模板里没有的信息", () => {
    const rows = { [CUSTOM_KEY]: [{ name: "印数", value: "3000" }] };
    const result = parseLayer(
      { condition: "sealed", ...rows },
      BUILT_IN.book,
      "item",
      "physical",
    );
    expect(result).toEqual({
      ok: true,
      value: { condition: "sealed", ...rows },
    });
  });

  it("作品层和版本层不收自己补充的信息", () => {
    const rows = { [CUSTOM_KEY]: [{ name: "印数", value: "3000" }] };
    expect(parseLayer({ format: "physical", ...rows }, BUILT_IN.book, "edition", "physical")).toEqual({
      ok: true,
      value: { format: "physical" },
    });
    expect(parseLayer(rows, BUILT_IN.game, "work")).toEqual({ ok: true, value: {} });
  });
});
