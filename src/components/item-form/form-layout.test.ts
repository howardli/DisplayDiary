import { describe, expect, it } from "vitest";
import { FREE_CATEGORY_ID, type CategoryInfo } from "@/lib/categories/model";
import { BUILT_IN, FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { FieldDef, TemplateDef } from "@/lib/templates/definition";
import { detailLabels, filledDetails, layoutOf, outsideErrorKeys } from "./form-layout";
import { emptyState, type FormState } from "./form-state";

const game = BUILT_IN.game;
const gameCategory: CategoryInfo = { id: "game", name: "游戏", templateId: "game", hidden: false };
const freeCategory: CategoryInfo = { id: FREE_CATEGORY_ID, name: "自由添加", templateId: null, hidden: false };
const keys = (fields: readonly FieldDef[]) => fields.map((field) => field.key);
const text = (key: string, required = false): FieldDef => ({ key, label: key, kind: "text", required });

describe("表单上出什么（layoutOf）", () => {
  it("新建一件东西：模板里各层的字段都出来，都能填，没有只能看的", () => {
    const layout = layoutOf(emptyState("game", game), game, gameCategory);
    expect(layout).toMatchObject({
      free: false,
      editing: false,
      format: "physical",
      digital: false,
      showWork: true,
      showEdition: true,
    });
    expect(keys(layout.shown.work)).toEqual(keys(game.work));
    expect(keys(layout.shown.edition)).toEqual(keys(game.edition));
    expect(layout.editable).toEqual(layout.shown);
    expect(layout.locked).toEqual({ work: [], edition: [], item: [] });
  });

  it("自带的模板没有必填的字段：形态收在“更多信息”里，能填的都算选填，明面上没有会出错的东西", () => {
    const layout = layoutOf(emptyState("game", game), game, gameCategory);
    expect([...game.work, ...game.edition].every((field) => !field.required)).toBe(true);
    expect(layout.required).toEqual({ work: [], edition: [], item: [] });
    expect(layout.optional).toEqual(layout.shown);
    expect(layout.formatOnSurface).toBe(false);
    expect(layout.formatInDetails).toBe(true);
    expect(layout.inDetails).toEqual(layout.optional);
    expect([...outsideErrorKeys(layout)]).toEqual([]);
  });

  it("选了数字版：形态是数字，字段按数字版的那一套出", () => {
    const withItemFields: TemplateDef = { ...game, item: { physical: [text("cart")], digital: [text("key")] } };
    const physical = layoutOf(emptyState("game", withItemFields), withItemFields, gameCategory);
    const digital = layoutOf(
      { ...emptyState("game", withItemFields), edition: { format: "digital" } },
      withItemFields,
      gameCategory,
    );
    expect(keys(physical.shown.item)).toEqual(["cart"]);
    expect(digital).toMatchObject({ format: "digital", digital: true });
    expect(keys(digital.shown.item)).toEqual(["key"]);
  });

  it("自由添加：没有作品和版本两层，也没有形态", () => {
    const layout = layoutOf(emptyState(FREE_CATEGORY_ID), FREE_TEMPLATE, freeCategory);
    expect(layout).toMatchObject({
      free: true,
      editionStep: false,
      format: undefined,
      showWork: false,
      showEdition: false,
      formatOnSurface: false,
      formatInDetails: false,
    });
    expect(layout.shown).toEqual({ work: [], edition: [], item: [] });
  });

  it("正在挑是哪个版本：挑好之前，下面要填的都不出", () => {
    const layout = layoutOf({ ...emptyState("game", game), mode: "pickVersion" }, game, gameCategory);
    expect(layout).toMatchObject({ choosing: true, identified: true, showWork: false, showEdition: false });
    expect(layout.shown).toEqual({ work: [], edition: [], item: [] });
    expect(layout.editable).toEqual({ work: [], edition: [], item: [] });
    expect(layout.formatInDetails).toBe(false);
  });

  it("选了目录里的版本：它带着值的字段只能看，形态也只能看；别的照样能填", () => {
    const form: FormState = {
      ...emptyState("game", game),
      mode: "existing",
      workSource: "catalog",
      editionSource: "catalog",
      work: { developer: "Nintendo" },
      edition: { platform: ["switch"], format: "physical" },
    };
    const layout = layoutOf(form, game, gameCategory);
    expect(layout).toMatchObject({ identified: true, workLocked: true, editionLocked: true, formatLocked: true });
    expect(keys(layout.locked.work)).toEqual(["developer"]);
    expect(keys(layout.locked.edition)).toEqual(["platform"]);
    expect(layout.editable.work).toEqual([]);
    expect(layout.editable.edition).toEqual([]);
    // 带出值的字段收在“更多信息”里
    expect(layout.inDetails.work.map((field) => field.key)).toContain("developer");
    expect(layout.inDetails.edition.map((field) => field.key)).toContain("platform");
  });

  it("自己填的版本：选中的和编辑的时候都能改", () => {
    const picked = layoutOf(
      { ...emptyState("game", game), mode: "existing", workSource: "own", editionSource: "own", work: { developer: "Nintendo" } },
      game,
      gameCategory,
    );
    expect(picked).toMatchObject({ workLocked: false, editionLocked: false, formatLocked: false });
    expect(picked.locked.work).toEqual([]);

    const editing = layoutOf(
      { ...emptyState("game", game), id: "item-1", mode: "edit", workSource: "own", editionSource: "own" },
      game,
      gameCategory,
    );
    expect(editing).toMatchObject({ editing: true, workLocked: false, editionLocked: false });
    expect(editing.editable.work).toEqual(editing.shown.work);
  });

  it("在目录里的作品下面新填一个版本：作品只能看，版本能填", () => {
    const layout = layoutOf(
      { ...emptyState("game", game), mode: "underWork", workSource: "catalog", work: { developer: "Nintendo" } },
      game,
      gameCategory,
    );
    expect(layout).toMatchObject({ workLocked: true, editionLocked: false, formatLocked: false });
    expect(keys(layout.locked.work)).toEqual(["developer"]);
    expect(layout.editable.edition).toEqual(layout.shown.edition);
  });

  it("编辑一件引用了目录版本的东西：作品和版本都只能看", () => {
    const layout = layoutOf(
      { ...emptyState("game", game), id: "item-1", mode: "edit", workSource: "catalog", editionSource: "catalog" },
      game,
      gameCategory,
    );
    expect(layout).toMatchObject({ editing: true, workLocked: true, editionLocked: true });
  });

  it("有必填的字段时形态摆在明面上，它和必填字段的错都算明面上的", () => {
    const template: TemplateDef = { ...game, work: [text("developer", true), text("firstReleaseYear")] };
    const layout = layoutOf(emptyState("game", template), template, gameCategory);
    expect(keys(layout.required.work)).toEqual(["developer"]);
    expect(keys(layout.optional.work)).toEqual(["firstReleaseYear"]);
    expect(layout.formatOnSurface).toBe(true);
    expect(layout.formatInDetails).toBe(false);
    expect([...outsideErrorKeys(layout)].sort()).toEqual(["edition.format", "work.developer"]);
  });
});

describe("“更多信息”的入口", () => {
  it("数里面已经填了几项：关联和标签算，盒子不算，空着的字段不算", () => {
    const form: FormState = {
      ...emptyState("game", game),
      areaId: "box-1",
      // 形态是默认的实体，不算填过
      edition: { format: "physical", editionName: "限定版", region: "" },
      relations: [{ type: "remake_of", toWorkId: "work-9", toWorkTitle: "旧作" }],
      tags: ["新手"],
    };
    expect(filledDetails(form, layoutOf(form, game, gameCategory).inDetails)).toBe(3);
  });

  it("入口上的小字按顺序说出里面都有什么", () => {
    const fields = { work: [text("developer")], edition: [text("platform")], item: [text("note")] };
    expect(detailLabels(fields, true, true)).toEqual([
      "developer", "关联", "形态", "platform", "note", "盒子", "标签",
    ]);
    expect(detailLabels(fields, false, false)).toEqual(["developer", "platform", "note", "盒子", "标签"]);
  });
});
