import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  CATEGORY_IDS,
  CATEGORY_LIST,
  FORMAT_KEY,
  RELATION_TYPES,
  fieldValueLabel,
  filterableFields,
  getTemplate,
  isFormat,
  layerFields,
  STANDARD_TEMPLATE_IDS,
  valueLabel,
  type CategoryDef,
  type FieldDef,
  type Layer,
} from "./registry";

const LAYERS: Layer[] = ["work", "edition", "item"];

// 把一个类别在所有形态下的所有字段都列出来。
function allFields(category: CategoryDef): { layer: Layer; field: FieldDef }[] {
  const result: { layer: Layer; field: FieldDef }[] = [];
  for (const layer of LAYERS) {
    const formats: (undefined | "physical" | "digital")[] =
      layer === "item" && !Array.isArray(category.item)
        ? ["physical", "digital"]
        : [undefined];
    for (const format of formats) {
      for (const field of layerFields(category, layer, format)) {
        result.push({ layer, field });
      }
    }
  }
  return result;
}

describe("类别定义", () => {
  it("每个类别编号都有定义，顺序和编号清单一致", () => {
    expect(CATEGORY_LIST.map((category) => category.id)).toEqual(CATEGORY_IDS);
    for (const id of CATEGORY_IDS) {
      expect(CATEGORIES[id].id).toBe(id);
      expect(CATEGORIES[id].label.length).toBeGreaterThan(0);
    }
  });

  it("只有自由添加没有作品层和版本层", () => {
    for (const category of CATEGORY_LIST) {
      expect(category.hasEdition).toBe(category.id !== "other");
    }
    expect(layerFields(CATEGORIES.other, "work")).toEqual([]);
    expect(layerFields(CATEGORIES.other, "edition")).toEqual([]);
    // 自由添加没有自己的字段，信息都在自己补充的那一份里
    expect(layerFields(CATEGORIES.other, "item")).toEqual([]);
  });

  it("标品就是书、唱片、游戏，都能拿来新建类别", () => {
    expect(CATEGORY_LIST.filter((category) => category.hasEdition).map((c) => c.id)).toEqual([
      "book",
      "music",
      "game",
    ]);
    expect([...STANDARD_TEMPLATE_IDS]).toEqual(["book", "music", "game"]);
  });

  it("按名字找模板时，不认识的名字当作没有", () => {
    expect(getTemplate("book")?.id).toBe("book");
    expect(getTemplate("constructor")).toBeUndefined();
    expect(getTemplate("")).toBeUndefined();
    expect(getTemplate(undefined)).toBeUndefined();
  });

  it("每一层里的字段名不重复，标签不为空", () => {
    for (const category of CATEGORY_LIST) {
      for (const layer of LAYERS) {
        const keys = layerFields(category, layer, "physical").map((field) => field.key);
        expect(new Set(keys).size, `${category.id}.${layer}`).toBe(keys.length);
        for (const field of layerFields(category, layer)) {
          expect(field.label.length, `${category.id}.${layer}.${field.key}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("有形态的类别，版本层第一项固定是形态，藏品层按形态各有一套", () => {
    for (const category of CATEGORY_LIST.filter((c) => c.hasFormat)) {
      expect(layerFields(category, "edition")[0].key).toBe(FORMAT_KEY);
      const item = category.item;
      if (Array.isArray(item)) {
        throw new Error(`${category.id} 的藏品层应该按形态分开`);
      }
      expect(item.physical?.length).toBeGreaterThan(0);
      expect(item.digital?.length).toBeGreaterThan(0);
    }
    for (const category of CATEGORY_LIST.filter((c) => !c.hasFormat)) {
      expect(Array.isArray(category.item)).toBe(true);
    }
  });

  it("单选和多选字段都有候选项，候选项的值不重复", () => {
    for (const category of CATEGORY_LIST) {
      for (const { field } of allFields(category)) {
        if (field.kind !== "select" && field.kind !== "multiselect") continue;
        expect(field.options?.length, `${category.id}.${field.key}`).toBeGreaterThan(0);
        const values = field.options!.map((option) => option.value);
        expect(new Set(values).size, `${category.id}.${field.key}`).toBe(values.length);
      }
    }
  });

  it("卡片角标和副标题引用的都是版本层里存在的字段", () => {
    for (const category of CATEGORY_LIST) {
      const keys = new Set(layerFields(category, "edition").map((field) => field.key));
      for (const key of [...category.badges, ...category.subtitle]) {
        expect(keys.has(key), `${category.id} 的 ${key}`).toBe(true);
      }
    }
  });

  it("能放进筛选栏的字段都有候选项，自由添加除外", () => {
    for (const category of CATEGORY_LIST) {
      const fields = filterableFields(category, "physical");
      if (category.id === "other") {
        expect(fields).toEqual([]);
        continue;
      }
      expect(fields.length, category.id).toBeGreaterThan(0);
      for (const { layer, field } of fields) {
        expect(["edition", "item"]).toContain(layer);
        expect(field.filterable).toBe(true);
        expect(field.options?.length).toBeGreaterThan(0);
      }
    }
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

describe("取值的显示文字", () => {
  const platform = layerFields(CATEGORIES.game, "edition").find((f) => f.key === "platform")!;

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
    const unused = layerFields(CATEGORIES.game, "item", "physical").find((f) => f.key === "codesUnused")!;
    expect(valueLabel(unused, true)).toBe("是");
    expect(valueLabel(unused, false)).toBe("否");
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

describe("给版本排序时要看的字段", () => {
  it("每个类别写的都是版本层真实存在的字段，写错了这里会拦下来", () => {
    for (const category of CATEGORY_LIST) {
      const keys = layerFields(category, "edition").map((field) => field.key);
      for (const key of category.preference ?? []) {
        expect(keys, `${category.label} 的 ${key}`).toContain(key);
      }
    }
  });

  it("游戏先看平台再看地区，唱片看介质；书和自由添加不按习惯排", () => {
    expect(CATEGORIES.game.preference).toEqual(["platform", "region"]);
    expect(CATEGORIES.music.preference).toEqual(["mediaFormat"]);
    expect(CATEGORIES.book.preference).toBeUndefined();
    expect(CATEGORIES.other.preference).toBeUndefined();
  });
});
