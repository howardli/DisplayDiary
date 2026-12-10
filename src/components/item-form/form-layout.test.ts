import { describe, expect, it } from "vitest";
import { FREE_CATEGORY_ID, type CategoryInfo } from "@/lib/categories/model";
import { BUILT_IN, FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { FieldDef, TemplateDef } from "@/lib/templates/definition";
import { detailLabels, detailSummary, filledDates, filledDetails, layoutOf, outsideErrorKeys } from "./form-layout";
import { formatChosen, newStarted } from "./form-transitions";
import { emptyState, type FormState } from "./form-state";

// 自己建的一个模板：字段和游戏的一样，只是一开头就出全部字段，没有“先从目录里找”的那一步（见 form-layout.ts 的 pickFirst）
const own: TemplateDef = { ...BUILT_IN.game, id: "3f2a1b0c-0000-4000-8000-000000000000", label: "战利品" };
const game = BUILT_IN.game;
const ownCategory: CategoryInfo = { id: "own-1", name: "战利品", templateId: own.id, hidden: false };
const gameCategory: CategoryInfo = { id: "game", name: "游戏", templateId: "game", hidden: false };
const freeCategory: CategoryInfo = { id: FREE_CATEGORY_ID, name: "自由添加", templateId: null, hidden: false };
const keys = (fields: readonly FieldDef[]) => fields.map((field) => field.key);
const text = (key: string, required = false): FieldDef => ({ key, label: key, kind: "text", required });
const withItemFields: TemplateDef = { ...own, item: { physical: [text("cart")], digital: [text("key")] } };

describe("表单上出什么（layoutOf）", () => {
  it("新建一件东西：模板里各层的字段都出来，都能填，没有只能看的", () => {
    const layout = layoutOf(emptyState("own-1", own), own, ownCategory);
    expect(layout).toMatchObject({
      free: false,
      pickFirst: false,
      editing: false,
      format: "physical",
      digital: false,
      showWork: true,
      showEdition: true,
    });
    expect(keys(layout.shown.work)).toEqual(keys(own.work));
    expect(keys(layout.shown.edition)).toEqual(keys(own.edition));
    expect(layout.editable).toEqual(layout.shown);
    expect(layout.locked).toEqual({ work: [], edition: [], item: [] });
  });

  it("没有必填的字段的模板：形态收在“更多信息”里，能填的都算选填，明面上没有会出错的东西", () => {
    const layout = layoutOf(emptyState("own-1", own), own, ownCategory);
    expect([...own.work, ...own.edition].every((field) => !field.required)).toBe(true);
    expect(layout.required).toEqual({ work: [], edition: [], item: [] });
    expect(layout.optional).toEqual(layout.shown);
    expect(layout.formatOnSurface).toBe(false);
    expect(layout.formatInDetails).toBe(true);
    expect(layout.inDetails).toEqual(layout.optional);
    expect([...outsideErrorKeys(layout)]).toEqual([]);
  });

  it("选了数字版：形态是数字，字段按数字版的那一套出", () => {
    const physical = layoutOf(emptyState("own-1", withItemFields), withItemFields, ownCategory);
    const digital = layoutOf(
      { ...emptyState("own-1", withItemFields), edition: { format: "digital" } },
      withItemFields,
      ownCategory,
    );
    expect(keys(physical.shown.item)).toEqual(["cart"]);
    expect(digital).toMatchObject({ format: "digital", digital: true });
    expect(keys(digital.shown.item)).toEqual(["key"]);
  });

  it("自由添加：没有作品和版本两层，也没有形态", () => {
    const layout = layoutOf(emptyState(FREE_CATEGORY_ID), FREE_TEMPLATE, freeCategory);
    expect(layout).toMatchObject({
      free: true,
      pickFirst: false,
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
    const layout = layoutOf({ ...emptyState("own-1", own), mode: "pickVersion" }, own, ownCategory);
    expect(layout).toMatchObject({ choosing: true, identified: true, pickFirst: false, showWork: false, showEdition: false });
    expect(layout.shown).toEqual({ work: [], edition: [], item: [] });
    expect(layout.editable).toEqual({ work: [], edition: [], item: [] });
    expect(layout.formatInDetails).toBe(false);
  });

  it("选了目录里的版本：它带着值的字段只能看，形态也只能看；别的照样能填", () => {
    const form: FormState = {
      ...emptyState("own-1", own),
      mode: "existing",
      workSource: "catalog",
      editionSource: "catalog",
      work: { developer: "Nintendo" },
      edition: { platform: ["switch"], format: "physical" },
    };
    const layout = layoutOf(form, own, ownCategory);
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
      { ...emptyState("own-1", own), mode: "existing", workSource: "own", editionSource: "own", work: { developer: "Nintendo" } },
      own,
      ownCategory,
    );
    expect(picked).toMatchObject({ workLocked: false, editionLocked: false, formatLocked: false });
    expect(picked.locked.work).toEqual([]);

    const editing = layoutOf(
      { ...emptyState("own-1", own), id: "item-1", mode: "edit", workSource: "own", editionSource: "own" },
      own,
      ownCategory,
    );
    expect(editing).toMatchObject({ editing: true, workLocked: false, editionLocked: false });
    expect(editing.editable.work).toEqual(editing.shown.work);
  });

  it("在目录里的作品下面新填一个版本：作品只能看，版本能填，能照着已有的版本填", () => {
    const layout = layoutOf(
      { ...emptyState("own-1", own), mode: "underWork", workSource: "catalog", work: { developer: "Nintendo" } },
      own,
      ownCategory,
    );
    expect(layout).toMatchObject({ workLocked: true, editionLocked: false, formatLocked: false });
    expect(keys(layout.locked.work)).toEqual(["developer"]);
    expect(layout.editable.edition).toEqual(layout.shown.edition);
  });

  it("编辑一件引用了目录版本的东西：作品和版本都只能看", () => {
    const layout = layoutOf(
      { ...emptyState("own-1", own), id: "item-1", mode: "edit", workSource: "catalog", editionSource: "catalog" },
      own,
      ownCategory,
    );
    expect(layout).toMatchObject({ editing: true, workLocked: true, editionLocked: true });
  });

  it("编辑一件挂着没带形态的目录版本的：形态这一项不出（编辑页上不能新填版本，选了也存不进去）。录入时能选", () => {
    const onBare: FormState = {
      ...emptyState("own-1", own),
      workId: "work-1",
      editionId: "e1",
      workSource: "catalog",
      editionSource: "catalog",
      edition: { platform: ["windows"] },
    };
    expect(layoutOf({ ...onBare, id: "item-1", mode: "edit" }, own, ownCategory)).toMatchObject({
      format: undefined,
      editionLocked: true,
      formatLocked: false,
      formatOnSurface: false,
      formatInDetails: false,
    });
    expect(layoutOf({ ...onBare, mode: "existing" }, own, ownCategory)).toMatchObject({
      format: undefined,
      formatInDetails: true,
    });
    // 带着形态的目录版本照旧：形态只能看地出着
    expect(layoutOf({ ...onBare, id: "item-1", mode: "edit", edition: { format: "digital" } }, own, ownCategory)).toMatchObject({
      formatLocked: true,
      formatInDetails: true,
    });
  });

  it("有必填的字段时形态摆在明面上，它和必填字段的错都算明面上的", () => {
    const template: TemplateDef = { ...own, work: [text("developer", true), text("firstReleaseYear")] };
    const layout = layoutOf(emptyState("own-1", template), template, ownCategory);
    expect(keys(layout.required.work)).toEqual(["developer"]);
    expect(keys(layout.optional.work)).toEqual(["firstReleaseYear"]);
    expect(layout.formatOnSurface).toBe(true);
    expect(layout.formatInDetails).toBe(false);
    expect([...outsideErrorKeys(layout)].sort()).toEqual(["edition.format", "work.developer"]);
  });
});

describe("自带的模板先从目录里找（见 form-layout.ts 的 pickFirst）", () => {
  it("还没选中、也没点“新建”：只出标题。基本信息、版本、形态都不出，藏品层自己加的字段照常能填，也还不能保存", () => {
    const template: TemplateDef = { ...game, item: { physical: [text("cart")], digital: [text("key")] } };
    const layout = layoutOf(emptyState("game", template), template, gameCategory);
    expect(layout).toMatchObject({ pickFirst: true, showWork: false, showEdition: false, formatOnSurface: false, formatInDetails: false });
    expect(layout.shown).toEqual({ work: [], edition: [], item: [text("cart")] });
    expect(layout.inDetails).toEqual({ work: [], edition: [], item: [text("cart")] });
    // “更多信息”的入口上也就只剩藏品层的字段
    expect(detailLabels(layout.inDetails, layout.editsRelations, layout.formatInDetails)).toEqual(["cart", "盒子", "标签"]);
  });

  it("点了联想底下的“新建”：用的还是这个模板的字段，都出来，都能填", () => {
    const template: TemplateDef = { ...game, item: { physical: [text("cart")], digital: [text("key")] } };
    const layout = layoutOf(newStarted(emptyState("game", template), "康熙字典"), template, gameCategory);
    expect(layout).toMatchObject({
      pickFirst: false,
      editing: false,
      format: "physical",
      showWork: true,
      showEdition: true,
      workLocked: false,
      editionLocked: false,
      formatLocked: false,
    });
    expect(keys(layout.shown.work)).toEqual(keys(game.work));
    expect(keys(layout.shown.edition)).toEqual(keys(game.edition));
    expect(layout.editable).toEqual(layout.shown);
    expect(layout.locked).toEqual({ work: [], edition: [], item: [] });
    // 形态默认实体，收在“更多信息”里
    expect(layout.formatInDetails).toBe(true);
    // 必填的只有标题
    expect(layout.required).toEqual({ work: [], edition: [], item: [] });
  });

  it("选中了目录里的版本、正在挑版本：都是选中了，不是“还没选”", () => {
    const existing: FormState = {
      ...emptyState("game", game),
      mode: "existing",
      workId: "work-1",
      editionId: "e1",
      workSource: "catalog",
      editionSource: "catalog",
    };
    expect(layoutOf(existing, game, gameCategory).pickFirst).toBe(false);
    expect(layoutOf({ ...existing, mode: "pickVersion", editionId: undefined }, game, gameCategory).pickFirst).toBe(false);
  });

  it("目录里的版本没带形态，选了形态：照着它填一个自己的版本。作品只能看，版本能填，能照着它填，形态还能换", () => {
    const now: FormState = {
      ...emptyState("game", game),
      mode: "existing",
      workId: "work-1",
      editionId: "e1",
      workSource: "catalog",
      editionSource: "catalog",
      work: { developer: "Nintendo" },
      edition: { platform: ["windows"], publisher: "某发行商" },
    };
    const layout = layoutOf({ ...now, ...formatChosen(now, game, "digital") }, game, gameCategory);
    expect(layout).toMatchObject({
      pickFirst: false,
      format: "digital",
      workLocked: true,
      editionLocked: false,
      formatLocked: false,
      withBases: true,
    });
    expect(keys(layout.locked.work)).toEqual(["developer"]);
    expect(layout.editable.edition).toEqual(layout.shown.edition);
  });

  it("选中了、编辑着自己填的版本（挂在目录里的作品下的也是自己填的）：资料照常能改，作品只能是看", () => {
    const mine: FormState = {
      ...emptyState("game", game),
      workId: "work-1",
      editionId: "e9",
      workSource: "catalog",
      editionSource: "own",
      work: { developer: "Nintendo" },
      edition: { format: "digital", platform: ["windows"], publisher: "某发行商" },
    };
    const picked = layoutOf({ ...mine, mode: "existing" }, game, gameCategory);
    expect(picked).toMatchObject({ pickFirst: false, workLocked: true, editionLocked: false, formatLocked: false });
    expect(keys(picked.locked.work)).toEqual(["developer"]);
    expect(picked.editable.edition).toEqual(picked.shown.edition);
    expect(layoutOf({ ...mine, id: "item-1", mode: "edit" }, game, gameCategory)).toMatchObject({
      editing: true,
      workLocked: true,
      editionLocked: false,
    });
  });

  it("编辑一件自由添加的、正要改成游戏的：也先从标题开始，能从目录里选；点了“新建”就自己填，还是修改这一件", () => {
    const converting: FormState = { ...emptyState("game", game), id: "item-1", mode: "edit" };
    expect(layoutOf(converting, game, gameCategory)).toMatchObject({ editing: true, pickFirst: true, showWork: false });

    const started = layoutOf(newStarted(converting, "巫师三"), game, gameCategory);
    expect(started).toMatchObject({ editing: true, pickFirst: false, showWork: true, showEdition: true, workLocked: false });
    expect(started.editable).toEqual(started.shown);
    // 自己填的东西挂上去以后，编辑页上照常能改
    const attached = layoutOf(
      { ...converting, workId: "work-1", editionId: "e1", workSource: "own", editionSource: "own" },
      game,
      gameCategory,
    );
    expect(attached).toMatchObject({ pickFirst: false, workLocked: false, editionLocked: false });
  });
});

describe("“更多信息”的入口", () => {
  it("数里面已经填了几项：关联和标签算，盒子不算，空着的字段不算", () => {
    const form: FormState = {
      ...emptyState("own-1", own),
      areaId: "box-1",
      // 形态是默认的实体，不算填过
      edition: { format: "physical", editionName: "限定版", region: "" },
      relations: [{ type: "remake_of", toWorkId: "work-9", toWorkTitle: "旧作" }],
      tags: ["新手"],
    };
    expect(filledDetails(form, layoutOf(form, own, ownCategory).optional)).toBe(3);
  });

  it("从目录里带出来的不算填过：选了目录里的东西，“更多信息”不会自己摊开", () => {
    const picked: FormState = {
      ...emptyState("game", game),
      mode: "existing",
      workSource: "catalog",
      editionSource: "catalog",
      work: { developer: "任天堂" },
      edition: { format: "physical", platform: ["switch"] },
    };
    const layout = layoutOf(picked, game, gameCategory);
    expect([...keys(layout.locked.work), ...keys(layout.locked.edition)]).toEqual(["developer", "platform"]);
    expect(filledDetails(picked, layout.optional)).toBe(0);
  });

  it("收在里面的日期填了几个：入口上写“已填几项”时算上它", () => {
    const base = emptyState("own-1", own);
    expect(filledDates(base)).toBe(0);
    expect(filledDates({ ...base, common: { ...base.common, notes: "随手记的" } })).toBe(0);
    expect(filledDates({ ...base, common: { ...base.common, acquiredAt: "2024-02-29" } })).toBe(1);
    expect(filledDates({ ...base, common: { ...base.common, acquiredAt: "2024", lostAt: "2025-03" } })).toBe(2);
  });

  it("入口上的小字按顺序说出里面都有什么", () => {
    const fields = { work: [text("developer")], edition: [text("platform")], item: [text("note")] };
    expect(detailLabels(fields, true, true)).toEqual(["developer", "关联", "形态", "platform", "note", "盒子", "标签"]);
    expect(detailLabels(fields, false, false)).toEqual(["developer", "platform", "note", "盒子", "标签"]);
  });

  it("入口上完整的一行：头上是收在里面的入手日期，编辑时还有失去日期，后面才是各层的字段", () => {
    const fields = { work: [text("developer")], edition: [text("platform")], item: [] };
    expect(detailSummary(fields, false, true, true)).toEqual([
      "入手日期",
      "developer",
      "关联",
      "形态",
      "platform",
      "盒子",
      "标签",
    ]);
    expect(detailSummary(fields, true, false, false)).toEqual([
      "入手日期",
      "失去日期",
      "developer",
      "platform",
      "盒子",
      "标签",
    ]);
    // 自由添加：模板里一个字段都没有，里面只有日期、盒子和标签
    const free = layoutOf(emptyState(FREE_CATEGORY_ID, FREE_TEMPLATE), FREE_TEMPLATE, freeCategory);
    expect(detailSummary(free.inDetails, free.editing, free.editsRelations, free.formatInDetails)).toEqual([
      "入手日期",
      "盒子",
      "标签",
    ]);
  });
});
