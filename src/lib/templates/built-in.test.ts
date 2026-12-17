import { describe, expect, it } from "vitest";
import { FORMAT_KEY, hasEditionFields, hasFacts, type FieldDef, type Layer, type TemplateDef } from "./definition.ts";
import {
  BUILT_IN,
  BUILT_IN_LIST,
  BUILT_IN_TEMPLATE_IDS,
  DEFAULT_FIELDS,
  FREE_TEMPLATE,
  RELATION_TYPES,
  builtInTemplate,
  defaultFieldLabel,
  isBuiltInTemplate,
} from "./built-in.ts";
import { layerFields, filterableFields } from "./values.ts";

const LAYERS: Layer[] = ["work", "edition", "item"];
// 自带的三个，加上自由添加
const ALL: readonly TemplateDef[] = [...BUILT_IN_LIST, FREE_TEMPLATE];

// 把一个模板在所有形态下的所有字段都列出来。
function allFields(template: TemplateDef): { layer: Layer; field: FieldDef }[] {
  const result: { layer: Layer; field: FieldDef }[] = [];
  for (const layer of LAYERS) {
    const formats: (undefined | "physical" | "digital")[] =
      layer === "item" && !Array.isArray(template.item)
        ? ["physical", "digital"]
        : [undefined];
    for (const format of formats) {
      for (const field of layerFields(template, layer, format)) {
        result.push({ layer, field });
      }
    }
  }
  return result;
}

describe("自带的模板", () => {
  it("就三个：书、唱片、游戏，顺序固定", () => {
    expect(BUILT_IN_LIST.map((template) => template.id)).toEqual(["book", "music", "game"]);
    expect([...BUILT_IN_TEMPLATE_IDS]).toEqual(["book", "music", "game"]);
    expect(BUILT_IN_LIST.map((template) => template.label)).toEqual(["书籍", "唱片", "游戏"]);
  });

  it("每个都有名字、常用标签，而且区分实体和数字", () => {
    for (const template of BUILT_IN_LIST) {
      expect(template.label.length, template.id).toBeGreaterThan(0);
      expect(template.suggestedTags.length, template.id).toBeGreaterThan(0);
      expect(template.hasFormat, template.id).toBe(true);
      expect(template.hasEdition, template.id).toBe(true);
    }
  });

  it("按编号找：认识的给出来；不认识的、自己建的编号，都当作没有", () => {
    expect(builtInTemplate("book")?.id).toBe("book");
    expect(builtInTemplate("constructor")).toBeUndefined();
    expect(builtInTemplate("")).toBeUndefined();
    expect(builtInTemplate(undefined)).toBeUndefined();
    expect(builtInTemplate("3f2a1b0c-0000-4000-8000-000000000000")).toBeUndefined();
    expect(isBuiltInTemplate("game")).toBe(true);
    expect(isBuiltInTemplate("other")).toBe(false);
  });
});

describe("模板的结构", () => {
  it("每个模板都有作品层和版本层，只有自由添加没有", () => {
    for (const template of ALL) {
      expect(template.hasEdition, template.id).toBe(template.id !== FREE_TEMPLATE.id);
    }
    expect(layerFields(FREE_TEMPLATE, "work")).toEqual([]);
    expect(layerFields(FREE_TEMPLATE, "edition")).toEqual([]);
    // 自由添加在藏品层一个自带的字段都没有，想记的都写在备注里
    expect(layerFields(FREE_TEMPLATE, "item")).toEqual([]);
  });

  it("每一层里的字段名不重复，标签不为空", () => {
    for (const template of ALL) {
      for (const layer of LAYERS) {
        const keys = layerFields(template, layer, "physical").map((field) => field.key);
        expect(new Set(keys).size, `${template.id}.${layer}`).toBe(keys.length);
        for (const field of layerFields(template, layer)) {
          expect(field.label.length, `${template.id}.${layer}.${field.key}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("有形态的模板，藏品层第一项固定是形态，藏品层按形态各有一套", () => {
    for (const template of ALL.filter((item) => item.hasFormat)) {
      expect(layerFields(template, "item", "physical")[0].key).toBe(FORMAT_KEY);
      expect(layerFields(template, "item", "digital")[0].key).toBe(FORMAT_KEY);
      expect(layerFields(template, "edition").map((field) => field.key)).not.toContain(FORMAT_KEY);
      if (Array.isArray(template.item)) {
        throw new Error(`${template.id} 的藏品层应该按形态分开`);
      }
    }
    for (const template of ALL.filter((item) => !item.hasFormat)) {
      expect(Array.isArray(template.item)).toBe(true);
    }
  });

  it("自带的模板在藏品层只有形态这一个自带字段：价格、新旧、放在哪儿都写在备注里，不再一项一项地填", () => {
    for (const template of BUILT_IN_LIST) {
      expect(layerFields(template, "item", "physical").map((field) => field.key), template.id).toEqual([FORMAT_KEY]);
      expect(layerFields(template, "item", "digital").map((field) => field.key), template.id).toEqual([FORMAT_KEY]);
    }
  });

  it("自带的模板里，作品和版本上没有一个必填的字段：必须写的只有名字，其余想填再填", () => {
    for (const template of BUILT_IN_LIST) {
      for (const layer of ["work", "edition"] as const) {
        for (const field of template[layer]) {
          expect(field.required, `${template.id}.${layer}.${field.key}`).toBeUndefined();
        }
      }
    }
  });

  it("单选和多选字段都有候选项，候选项的值不重复", () => {
    for (const template of ALL) {
      for (const { field } of allFields(template)) {
        if (field.kind !== "select" && field.kind !== "multiselect") continue;
        expect(field.options?.length, `${template.id}.${field.key}`).toBeGreaterThan(0);
        const values = field.options!.map((option) => option.value);
        expect(new Set(values).size, `${template.id}.${field.key}`).toBe(values.length);
      }
    }
  });

  it("卡片角标和副标题引用的，都是它们所在那一层里真实存在的字段", () => {
    for (const template of ALL) {
      const badges = new Set(layerFields(template, "edition").map((field) => field.key));
      for (const key of template.badges) {
        expect(badges.has(key), `${template.id} 的角标 ${key}`).toBe(true);
      }
      const subtitle = new Set(
        layerFields(template, template.subtitleLayer).map((field) => field.key),
      );
      for (const key of template.subtitle) {
        expect(subtitle.has(key), `${template.id} 的副标题 ${key}`).toBe(true);
      }
      // 署名引用的也是作品层里真实存在的字段
      const work = new Set(layerFields(template, "work").map((field) => field.key));
      for (const key of template.byline ?? []) {
        expect(work.has(key), `${template.id} 的署名 ${key}`).toBe(true);
      }
    }
    // 自带的三个，副标题都在版本层；卡片上都写着谁做的：书的作者、唱片的艺术家、游戏的开发商
    for (const template of BUILT_IN_LIST) expect(template.subtitleLayer).toBe("edition");
    expect(BUILT_IN_LIST.map((template) => template.byline)).toEqual([["author"], ["artist"], ["developer"]]);
    // 自由添加没有作品，也就没有署名
    expect(FREE_TEMPLATE.byline).toBeUndefined();
  });

  it("能放进筛选栏的字段都有候选项，自由添加除外", () => {
    for (const template of ALL) {
      const fields = filterableFields(template, "physical");
      if (template === FREE_TEMPLATE) {
        expect(fields).toEqual([]);
        continue;
      }
      expect(fields.length, template.id).toBeGreaterThan(0);
      for (const { layer, field } of fields) {
        expect(["work", "edition", "item"]).toContain(layer);
        expect(field.filterable).toBe(true);
        expect(field.options?.length).toBeGreaterThan(0);
        // 字段确实在它说的那一层里
        expect(layerFields(template, layer, "physical").some((own) => own.key === field.key), `${template.id}.${layer}.${field.key}`).toBe(true);
      }
    }
    // 游戏的平台、地区在版本层，形态在藏品层，都能筛；开发商在作品层，是文本，不能筛。
    expect(filterableFields(BUILT_IN.game, "physical").map(({ layer, field }) => `${layer}.${field.key}`)).toEqual([
      "edition.platform",
      "edition.region",
      "item.format",
    ]);
  });

  it("版本层有没有要填的东西：自带的三个都有，自由添加没有", () => {
    for (const template of BUILT_IN_LIST) expect(hasEditionFields(template)).toBe(true);
    expect(hasEditionFields(FREE_TEMPLATE)).toBe(false);
    // 不区分形态、版本层又没有字段的模板，就是“用默认版本”的那种
    expect(hasEditionFields({ ...FREE_TEMPLATE, hasEdition: true })).toBe(false);
    expect(
      hasEditionFields({
        ...FREE_TEMPLATE,
        hasEdition: true,
        edition: [{ key: "x", label: "版次", kind: "text" }],
      }),
    ).toBe(true);
  });

  it("基本信息或版本上有没有要填的：自带的三个都有，自由添加和只在藏品上加了字段的类别没有", () => {
    for (const template of BUILT_IN_LIST) expect(hasFacts(template), template.id).toBe(true);
    expect(hasFacts(FREE_TEMPLATE)).toBe(false);
    expect(
      hasFacts({ ...FREE_TEMPLATE, hasEdition: true, item: [{ key: "x", label: "成色", kind: "text" }] }),
    ).toBe(false);
    expect(
      hasFacts({ ...FREE_TEMPLATE, hasEdition: true, work: [{ key: "x", label: "国家", kind: "text" }] }),
    ).toBe(true);
  });

  it("卡片栏位的形状写在自己的定义里：书籍 7:10，唱片是方的；游戏和自由添加没说，各处按默认的来", () => {
    expect(BUILT_IN.book.slot).toBe(0.7);
    expect(BUILT_IN.music.slot).toBe(1);
    expect(BUILT_IN.game.slot).toBeUndefined();
    expect(FREE_TEMPLATE.slot).toBeUndefined();
  });

  it("定死的层和“同一样东西”怎么比，也写在定义里：自带的三个基本信息和版本定死，比的几项都是基本信息里真实存在的字段", () => {
    for (const template of BUILT_IN_LIST) {
      expect(template.closed, template.id).toEqual(["work", "edition"]);
      const work = new Set(layerFields(template, "work").map((field) => field.key));
      for (const key of [...template.identity!.makers, ...template.identity!.traits]) {
        expect(work.has(key), `${template.id} 的 ${key}`).toBe(true);
      }
    }
    // 书比作者，唱片比表演者和专辑类型，游戏只比标题、罗马数字算一样
    expect(BUILT_IN_LIST.map((template) => template.identity)).toEqual([
      { makers: ["author"], traits: [], numerals: false },
      { makers: ["artist"], traits: ["albumType"], numerals: false },
      { makers: [], traits: [], numerals: true },
    ]);
    // 自由添加什么都不定：三层都能加，基本信息里的每一项都要一样
    expect(FREE_TEMPLATE.closed).toBeUndefined();
    expect(FREE_TEMPLATE.identity).toBeUndefined();
  });

  it("关系类型的值互不重复，正反两个方向的标签都有", () => {
    const values = RELATION_TYPES.map((relation) => relation.value);
    expect(new Set(values).size).toBe(values.length);
    for (const relation of RELATION_TYPES) {
      expect(relation.label.length).toBeGreaterThan(0);
      expect(relation.inverseLabel.length).toBeGreaterThan(0);
      expect(relation.formLabel.length).toBeGreaterThan(0);
    }
  });
});

describe("每个模板都有的默认字段", () => {
  it("名称、入手日期、失去日期、备注四个，标签从这一份里取", () => {
    expect(DEFAULT_FIELDS.map((field) => field.label)).toEqual(["名称", "入手日期", "失去日期", "备注"]);
    expect(DEFAULT_FIELDS.map((field) => field.required).filter(Boolean)).toHaveLength(1);
    expect(defaultFieldLabel("title")).toBe("名称");
    expect(defaultFieldLabel("notes")).toBe("备注");
  });
});

describe("给版本排序时要看的字段", () => {
  it("每个模板写的都是版本层真实存在的字段，写错了这里会拦下来", () => {
    for (const template of ALL) {
      const keys = layerFields(template, "edition").map((field) => field.key);
      for (const key of template.preference ?? []) {
        expect(keys, `${template.label} 的 ${key}`).toContain(key);
      }
    }
  });

  it("游戏先看平台再看地区，唱片看介质；书和自由添加不按习惯排", () => {
    expect(BUILT_IN.game.preference).toEqual(["platform", "region"]);
    expect(BUILT_IN.music.preference).toEqual(["mediaFormat"]);
    expect(BUILT_IN.book.preference).toBeUndefined();
    expect(FREE_TEMPLATE.preference).toBeUndefined();
  });
});
