import { describe, expect, it } from "vitest";
import {
  BUILT_IN,
  BUILT_IN_LIST,
  BUILT_IN_TEMPLATE_IDS,
  DEFAULT_FIELDS,
  FORMAT_KEY,
  FREE_TEMPLATE,
  RELATION_TYPES,
  badgeLabels,
  builtInTemplate,
  defaultFieldLabel,
  editionSummary,
  fieldValueLabel,
  filterableFields,
  hasEditionFields,
  isBuiltInTemplate,
  isFormat,
  layerFields,
  subtitleLabel,
  valueLabel,
  type FieldDef,
  type Layer,
  type TemplateDef,
} from "./registry";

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

  it("每个都有名字、说明、常用标签、条码记的地方，而且区分实体和数字", () => {
    for (const template of BUILT_IN_LIST) {
      expect(template.label.length, template.id).toBeGreaterThan(0);
      expect(template.hint.length, template.id).toBeGreaterThan(0);
      expect(template.suggestedTags.length, template.id).toBeGreaterThan(0);
      expect(template.barcodeKey, template.id).not.toBeNull();
      expect(template.hasFormat, template.id).toBe(true);
      expect(template.hasEdition, template.id).toBe(true);
    }
    // 书的条码是 ISBN，唱片和游戏是普通的条码
    expect(BUILT_IN.book.barcodeKey).toBe("isbn");
    expect(BUILT_IN.music.barcodeKey).toBe("barcode");
    expect(BUILT_IN.game.barcodeKey).toBe("barcode");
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
    // 自由添加在藏品层只自带一个“条码”，其余想记的都写在备注里
    expect(layerFields(FREE_TEMPLATE, "item").map((field) => field.key)).toEqual(["barcode"]);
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

  it("有形态的模板，版本层第一项固定是形态，藏品层按形态各有一套", () => {
    for (const template of ALL.filter((item) => item.hasFormat)) {
      expect(layerFields(template, "edition")[0].key).toBe(FORMAT_KEY);
      if (Array.isArray(template.item)) {
        throw new Error(`${template.id} 的藏品层应该按形态分开`);
      }
    }
    for (const template of ALL.filter((item) => !item.hasFormat)) {
      expect(Array.isArray(template.item)).toBe(true);
    }
  });

  it("自带的模板在藏品层一个字段都没有：价格、新旧、放在哪儿都写在备注里，不再一项一项地填", () => {
    for (const template of BUILT_IN_LIST) {
      expect(layerFields(template, "item", "physical"), template.id).toEqual([]);
      expect(layerFields(template, "item", "digital"), template.id).toEqual([]);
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
    }
    // 自带的三个，副标题都在版本层
    for (const template of BUILT_IN_LIST) expect(template.subtitleLayer).toBe("edition");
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
    // 游戏的形态、平台、地区在版本层，都能筛；开发商在作品层，是文本，不能筛。
    // 藏品层自带的没有字段，所以藏品层没什么可筛的
    expect(filterableFields(BUILT_IN.game, "physical").map(({ layer, field }) => `${layer}.${field.key}`)).toEqual([
      "edition.format",
      "edition.platform",
      "edition.region",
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

describe("取值的显示文字", () => {
  const platform = layerFields(BUILT_IN.game, "edition").find((f) => f.key === "platform")!;

  it("候选项显示标签，自定义的照原样显示", () => {
    expect(valueLabel(platform, "switch")).toBe("Switch");
    expect(valueLabel(platform, "我自己的平台")).toBe("我自己的平台");
  });

  it("多选用顿号连起来，空值不占位", () => {
    expect(fieldValueLabel(platform, ["ps5", "steam"])).toBe("PS5、Steam");
    expect(fieldValueLabel(platform, [])).toBe("");
    expect(fieldValueLabel(platform, undefined)).toBe("");
  });

  it("布尔值和带单位的数字", () => {
    const opened: FieldDef = { key: "opened", label: "开盒了吗", kind: "boolean" };
    expect(valueLabel(opened, true)).toBe("是");
    expect(valueLabel(opened, false)).toBe("否");
    const weight: FieldDef = { key: "weightG", label: "重量", kind: "number", unit: "g" };
    expect(valueLabel(weight, 3.7)).toBe("3.7 g");
  });

  it("isFormat 只认实体和数字", () => {
    expect(isFormat("physical")).toBe(true);
    expect(isFormat("digital")).toBe(true);
    expect(isFormat("Physical")).toBe(false);
    expect(isFormat(undefined)).toBe(false);
  });
});

describe("卡片和联想上怎么显示", () => {
  const game = BUILT_IN.game;
  const edition = {
    format: "physical",
    platform: ["ps5", "steam"],
    editionName: "标准版",
    region: "hk-zh",
  };

  it("角标是版本层上的取值，副标题取模板说的那一层", () => {
    expect(badgeLabels(game, edition)).toEqual(["PS5", "Steam"]);
    expect(subtitleLabel(game, {}, edition)).toBe("标准版 · 港中版");
  });

  it("一个版本的说明：角标在前，副标题在后", () => {
    expect(editionSummary(game, edition)).toBe("PS5、Steam · 标准版 · 港中版");
  });

  it("副标题记在作品层的模板，从作品上取", () => {
    const byWork: TemplateDef = { ...game, subtitleLayer: "work", subtitle: ["developer"] };
    expect(subtitleLabel(byWork, { developer: "Nintendo" }, edition)).toBe("Nintendo");
    // 版本的说明里不带上作品层的副标题
    expect(editionSummary(byWork, edition)).toBe("PS5、Steam");
  });

  it("没有版本、没有取值时什么都不显示", () => {
    expect(badgeLabels(game, null)).toEqual([]);
    expect(subtitleLabel(game, {}, null)).toBe("");
    expect(editionSummary(game, undefined)).toBe("");
    expect(editionSummary(game, {})).toBe("");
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
