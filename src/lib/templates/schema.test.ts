// 表单交上来的“类别上自己定的部分”的结构校验（schema.ts）：字段的提示和单位有多长、先去了空白再数。
// 结构之外的规矩在 fields.test.ts 里测。
import { describe, expect, it } from "vitest";
import type { Layer } from "./definition.ts";
import { FIELD_HINT_MAX, FIELD_UNIT_MAX, type OwnFieldInput } from "./fields.ts";
import { templateFieldsSchema } from "./schema.ts";

// 一个最普通的字段：基本信息里的文本
const field = (overrides: Partial<OwnFieldInput> & { layer: Layer }): OwnFieldInput => ({
  label: "字段",
  kind: "text",
  required: false,
  options: [],
  ...overrides,
});
const payload = (fields: OwnFieldInput[]) => ({ hasFormat: false, fields, suggestedTags: [], slot: null });

describe("类别上自己定的部分的结构校验", () => {
  it("提示和单位先去掉首尾空白再数字数：正好到头的收，多一个字的不收，并说清是最多几个字", () => {
    const hint = "字".repeat(FIELD_HINT_MAX);
    const unit = "字".repeat(FIELD_UNIT_MAX);
    const ok = templateFieldsSchema.safeParse(
      payload([field({ layer: "edition", kind: "number", placeholder: `  ${hint}  `, unit: ` ${unit} ` })]),
    );
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.fields[0]).toMatchObject({ placeholder: hint, unit });

    const longHint = templateFieldsSchema.safeParse(payload([field({ layer: "edition", placeholder: `${hint}字` })]));
    expect(longHint.success).toBe(false);
    if (!longHint.success) {
      expect(longHint.error.issues[0]?.message).toBe(`提示最多 ${FIELD_HINT_MAX} 个字`);
    }

    const longUnit = templateFieldsSchema.safeParse(
      payload([field({ layer: "edition", kind: "number", unit: `${unit}字` })]),
    );
    expect(longUnit.success).toBe(false);
    if (!longUnit.success) {
      expect(longUnit.error.issues[0]?.message).toBe(`单位最多 ${FIELD_UNIT_MAX} 个字`);
    }
  });

  it("没写的照样收，字段上就没有这一项，和以前存的一样；只写了空白的去掉空白，当成没写（见 fields.test.ts）", () => {
    const parsed = templateFieldsSchema.safeParse(
      payload([
        field({ layer: "edition" }),
        field({ layer: "edition", kind: "number", placeholder: "   ", unit: " " }),
      ]),
    );
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.fields[0]).not.toHaveProperty("placeholder");
      expect(parsed.data.fields[0]).not.toHaveProperty("unit");
      // 这里只管结构：空串照收，当成没写是 checkFields 的事
      expect(parsed.data.fields[1]).toMatchObject({ placeholder: "", unit: "" });
    }
  });
});
