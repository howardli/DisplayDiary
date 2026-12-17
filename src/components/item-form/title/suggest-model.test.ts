import { describe, expect, it } from "vitest";
import { BUILT_IN, FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { TemplateDef } from "@/lib/templates/definition";
import { suggestPartsOf, type SuggestInput } from "./suggest-model";

// 自己建的两个类别。手办什么字段都没加：基本信息和版本上没有要填的，一开头就出全部字段。
// 勋章的基本信息上有字段：和书、唱片、游戏一个走法，一开头只出标题（见 form-layout.ts 的 pickFirst）
const figure: TemplateDef = { ...FREE_TEMPLATE, id: "t-figure", label: "手办", hasEdition: true };
const medal: TemplateDef = {
  ...FREE_TEMPLATE,
  id: "t-medal",
  label: "勋章",
  hasEdition: true,
  work: [{ key: "f_country", label: "国家", kind: "text" }],
};

// 一开头只出标题的：预制的三个和自己建的都在里面，外加跨着所有类别找（添加页上的搜索，不给模板）
const titleFirst: [string, TemplateDef | undefined][] = [
  [BUILT_IN.book.id, BUILT_IN.book],
  [BUILT_IN.music.id, BUILT_IN.music],
  [BUILT_IN.game.id, BUILT_IN.game],
  [medal.id, medal],
  ["跨类别", undefined],
];

// 没特别说的几项都按最常见的来：不是链接、没在等、按书找、区分版本、已经查完过
const parts = (input: Partial<SuggestInput>) =>
  suggestPartsOf({
    link: null,
    loading: false,
    rows: 0,
    template: BUILT_IN.book,
    hasEditions: true,
    answered: true,
    ...input,
  });

describe("联想列表该出哪几块", () => {
  it("贴的是豆瓣的条目链接：只出“从豆瓣收录”，不去找作品；认不出的地址只出一句话", () => {
    const link = parts({ link: "ok", loading: true, rows: 3 });
    expect(link).toEqual({ link: "ok", loading: false, rows: 0, footer: false, shown: true });
    const odd = parts({ link: "unsupported" });
    expect(odd).toEqual({ link: "unsupported", loading: false, rows: 0, footer: false, shown: true });
  });

  it("一开头只出标题的：查完以后“新建”那一行一直在，一条都对不上、等新结果时也留着", () => {
    for (const [name, template] of titleFirst) {
      const found = parts({ rows: 2, template });
      expect(found, name).toEqual({ link: null, loading: false, rows: 2, footer: true, shown: true });
      const none = parts({ rows: 0, template });
      expect(none, name).toEqual({ link: null, loading: false, rows: 0, footer: true, shown: true });
      // 等新结果时留着的是上一次的结果
      const waiting = parts({ loading: true, rows: 2, template });
      expect(waiting, name).toEqual({ link: null, loading: true, rows: 2, footer: true, shown: true });
      // 上一次一条都没有：等的时候“新建”那一行照样留着，不一闪一闪
      const waitingEmpty = parts({ loading: true, rows: 0, template });
      expect(waitingEmpty, name).toEqual({ link: null, loading: true, rows: 0, footer: true, shown: true });
    }
  });

  it("第一次还没查完时先不弹：查到了对得上的作品，它们排在“新建”上面，连着一起出来才不会挪", () => {
    for (const [name, template] of titleFirst) {
      const waiting = parts({ loading: true, answered: false, template });
      expect(waiting, name).toEqual({
        link: null,
        loading: true,
        rows: 0,
        footer: false,
        shown: false,
      });
      // 查到了：一起出来
      expect(parts({ rows: 3, answered: true, template }), name).toMatchObject({
        rows: 3,
        footer: true,
        shown: true,
      });
      // 查完了一条都没有：“新建《X》 还没有录过”
      expect(parts({ rows: 0, answered: true, template }), name).toMatchObject({
        footer: true,
        shown: true,
      });
    }
  });

  it("一开头就出全部字段的类别：不用点“新建”，一条都对不上就不弹，结果还没回来时也不给“正在找…”留位置", () => {
    const none = parts({ rows: 0, template: figure });
    expect(none).toEqual({ link: null, loading: false, rows: 0, footer: false, shown: false });
    const waiting = parts({ loading: true, answered: false, template: figure });
    expect(waiting).toEqual({ link: null, loading: true, rows: 0, footer: false, shown: false });
    // 查完过也没有：照旧不弹
    expect(parts({ rows: 0, answered: true, template: figure }).shown).toBe(false);
  });

  it("一开头就出全部字段的类别有对得上的：列出来，底下跟着“新建”", () => {
    expect(parts({ rows: 1, template: figure })).toEqual({
      link: null,
      loading: false,
      rows: 1,
      footer: true,
      shown: true,
    });
  });

  it("版本层没有要填的东西时不出“新建”那一行，只剩下作品的行", () => {
    expect(parts({ rows: 1, hasEditions: false })).toEqual({
      link: null,
      loading: false,
      rows: 1,
      footer: false,
      shown: true,
    });
    expect(parts({ rows: 0, hasEditions: false }).shown).toBe(false);
  });
});
