import { describe, expect, it } from "vitest";
import { BUILT_IN, FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { TemplateDef } from "@/lib/templates/definition";
import { suggestPartsOf } from "./suggest-model";

// 自己建的一个类别：有作品层，也区分版本
const figure: TemplateDef = { ...FREE_TEMPLATE, id: "t-figure", label: "手办", hasEdition: true };

describe("联想列表该出哪几块", () => {
  it("贴的是豆瓣的条目链接：只出“从豆瓣收录”，不去找作品；认不出的地址只出一句话", () => {
    const link = suggestPartsOf({ link: "ok", loading: true, rows: 3, template: BUILT_IN.book, hasEditions: true });
    expect(link).toEqual({ link: "ok", loading: false, rows: 0, footer: false, shown: true });
    const odd = suggestPartsOf({ link: "unsupported", loading: false, rows: 0, template: BUILT_IN.book, hasEditions: true });
    expect(odd).toEqual({ link: "unsupported", loading: false, rows: 0, footer: false, shown: true });
  });

  it("书、唱片、游戏：“新建”那一行一直在，一条都对不上、结果还没回来时也在", () => {
    for (const template of [BUILT_IN.book, BUILT_IN.music, BUILT_IN.game]) {
      const found = suggestPartsOf({ link: null, loading: false, rows: 2, template, hasEditions: true });
      expect(found, template.id).toMatchObject({ footer: true, rows: 2, shown: true });
      const none = suggestPartsOf({ link: null, loading: false, rows: 0, template, hasEditions: true });
      expect(none, template.id).toMatchObject({ footer: true, rows: 0, shown: true });
      const waiting = suggestPartsOf({ link: null, loading: true, rows: 0, template, hasEditions: true });
      expect(waiting, template.id).toMatchObject({ footer: true, loading: true, shown: true });
    }
  });

  it("跨着所有类别找（添加页上的搜索）：同上，选中了才进表单", () => {
    expect(suggestPartsOf({ link: null, loading: true, rows: 0, template: undefined, hasEditions: true })).toMatchObject({
      footer: true,
      shown: true,
    });
  });

  it("自己建的类别：一条都对不上就不弹，结果还没回来时也不给“正在找…”留位置", () => {
    const none = suggestPartsOf({ link: null, loading: false, rows: 0, template: figure, hasEditions: true });
    expect(none).toEqual({ link: null, loading: false, rows: 0, footer: false, shown: false });
    const waiting = suggestPartsOf({ link: null, loading: true, rows: 0, template: figure, hasEditions: true });
    expect(waiting).toMatchObject({ loading: true, footer: false, shown: false });
  });

  it("自己建的类别有对得上的：列出来，底下跟着“新建”", () => {
    const found = suggestPartsOf({ link: null, loading: false, rows: 1, template: figure, hasEditions: true });
    expect(found).toEqual({ link: null, loading: false, rows: 1, footer: true, shown: true });
  });

  it("版本层没有要填的东西时不出“新建”那一行，只剩下作品的行", () => {
    const found = suggestPartsOf({ link: null, loading: false, rows: 1, template: figure, hasEditions: false });
    expect(found).toEqual({ link: null, loading: false, rows: 1, footer: false, shown: true });
    expect(suggestPartsOf({ link: null, loading: false, rows: 0, template: figure, hasEditions: false }).shown).toBe(false);
  });
});
