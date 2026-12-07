import { describe, expect, it } from "vitest";
import type { EditionLookup } from "@/lib/items/types";
import type { Source } from "@/lib/items/source";
import { BUILT_IN } from "@/lib/templates/built-in";
import {
  afterCategoryChange,
  anotherPicked,
  baseChosen,
  editionPicked,
  formatChanged,
  formatChosen,
  titleChanged,
  versionRepointed,
} from "./form-transitions";
import { baseOf, emptyState, storedCover, type FormState } from "./form-state";

// 联想里或挑版本时的一个版本，别的字段这里用不上
const edition = (
  editionId: string,
  source: Source,
  editionAttributes: Record<string, unknown>,
  extra: Partial<EditionLookup> = {},
): EditionLookup => ({
  editionId,
  source,
  editionAttributes,
  workId: "work-1",
  workTitle: "The Witcher 3: Wild Hunt",
  workAttributes: {},
  workChineseName: null,
  workAliases: [],
  templateId: "game",
  templateName: "游戏",
  summary: "",
  itemCount: 0,
  latestItemId: null,
  coverMediaId: null,
  ownCoverMediaId: null,
  siblings: 2,
  workCoverMediaId: null,
  workSource: "catalog",
  ...extra,
});

const game = BUILT_IN.game;
const fresh = (): FormState => emptyState("game", game);

describe("选了现成的版本", () => {
  it("作品和版本的信息都从它那里来，照片重新开始，不再照着谁填", () => {
    const next = { ...fresh(), title: "旧标题", baseId: "base-1", ...editionPicked(edition("e1", "catalog", { platform: ["ps5"] })) };
    expect(next).toMatchObject({ mode: "existing", editionId: "e1", workId: "work-1", title: "The Witcher 3: Wild Hunt" });
    expect(next.edition).toEqual({ platform: ["ps5"] });
    expect(next.photos).toEqual([]);
    expect(next.bases).toEqual([]);
    expect(next.baseId).toBeNull();
  });

  it("版本带着封面：目录里的取它的封面，自己填的只认它自己原来就有的", () => {
    const fromCatalog = editionPicked(edition("e1", "catalog", {}, { coverMediaId: "cover-1" }));
    expect(fromCatalog.editionCover?.mediaId).toBe("cover-1");
    // 自己填的版本：coverMediaId 可能是顶上去的作品的图，那不算
    const own = editionPicked(edition("e2", "own", {}, { coverMediaId: "work-cover", ownCoverMediaId: "own-cover" }));
    expect(own.editionCover?.mediaId).toBe("own-cover");
    const bare = editionPicked(edition("e3", "own", {}, { coverMediaId: "work-cover" }));
    expect(bare.editionCover).toBeNull();
  });
});

describe("形态", () => {
  it("换成数字版：照片和版本封面都不要了；换回实体版，封面不要了", () => {
    const now = { ...fresh(), photos: [storedCover("m1")], coverKey: "m1", editionCover: storedCover("c1") };
    const digital = formatChanged(now, "digital");
    expect(digital.edition.format).toBe("digital");
    expect(digital.photos).toEqual([]);
    expect(digital.coverKey).toBeNull();
    expect(digital.editionCover?.mediaId).toBe("c1");
    expect(formatChanged(digital, "physical")).toMatchObject({ edition: { format: "physical" }, editionCover: null });
  });

  it("选中的目录版本没带形态：选了就是照着它填一个自己的版本，资料都带过来", () => {
    const now: FormState = {
      ...fresh(),
      mode: "existing",
      editionId: "e1",
      editionSource: "catalog",
      edition: { platform: ["switch"], region: ["jp"] },
      photos: [storedCover("m1")],
    };
    const next = formatChosen(now, game, "digital");
    expect(next).toMatchObject({ mode: "underWork", editionId: undefined, editionSource: null, baseId: "e1" });
    expect(next.edition).toEqual({ platform: ["switch"], region: ["jp"], format: "digital" });
    expect(next.bases).toEqual([{ editionId: "e1", source: "catalog", attributes: now.edition }]);
    // 照片留在表单里（数字版提交时不带照片，见 buildPayload；换回实体版它们还在）
    expect(next.photos).toHaveLength(1);
  });

  it("带着形态的目录版本，形态改不了；自己填的版本照常换", () => {
    const locked: FormState = { ...fresh(), mode: "existing", editionSource: "catalog", edition: { format: "physical" } };
    expect(formatChosen(locked, game, "digital")).toBe(locked);
    const own: FormState = { ...fresh(), mode: "existing", editionSource: "own", edition: { format: "physical" } };
    expect(formatChosen(own, game, "digital").edition.format).toBe("digital");
  });
});

describe("换版本", () => {
  it("有好几个版本时回到挑版本那一步；只有一个时，照着现在这个填一个新的", () => {
    const now: FormState = { ...fresh(), mode: "existing", editionId: "e1", editionSource: "catalog", edition: { platform: ["ps5"] } };
    expect(anotherPicked({ ...now, versionCount: 3 }, game)).toMatchObject({ mode: "pickVersion", editionId: undefined, edition: {} });
    expect(anotherPicked({ ...now, versionCount: 1 }, game)).toMatchObject({
      mode: "underWork",
      editionId: undefined,
      edition: { format: "physical" },
      bases: [{ editionId: "e1", source: "catalog", attributes: { platform: ["ps5"] } }],
    });
  });

  it("编辑时换到了别的版本上：还是编辑，形态跟着新版本走，藏品层按新形态重来", () => {
    const now: FormState = {
      ...fresh(),
      id: "item-1",
      mode: "edit",
      editionId: "e1",
      edition: { format: "physical" },
      photos: [storedCover("m1")],
      item: { note: "x" },
    };
    const next = versionRepointed(now, edition("e2", "catalog", { format: "digital" }));
    expect(next).toMatchObject({ id: "item-1", mode: "edit", editionId: "e2", edition: { format: "digital" } });
    expect(next.photos).toEqual([]);
    expect(next.item).toEqual({});
    // 形态没变时，照片和藏品层都留着
    const sameShape = versionRepointed(now, edition("e3", "catalog", { format: "physical", region: ["us"] }));
    expect(sameShape.photos).toHaveLength(1);
    expect(sameShape.item).toEqual({ note: "x" });
  });
});

describe("照着哪一个填", () => {
  const withBases: FormState = {
    ...fresh(),
    mode: "underWork",
    bases: [baseOf(edition("e1", "catalog", { format: "digital", platform: ["steam"] })), baseOf(edition("e2", "own", { platform: ["ps5"] }))],
    photos: [storedCover("m1")],
  };

  it("底子的资料预填进来，形态用底子的；从实体换成数字，照片不要了", () => {
    const next = baseChosen(withBases, "e1");
    expect(next.baseId).toBe("e1");
    expect(next.edition).toEqual({ format: "digital", platform: ["steam"] });
    expect(next.photos).toEqual([]);
    // 底子没带形态：形态留着现在的
    const second = baseChosen({ ...withBases, edition: { format: "physical", region: ["jp"] } }, "e2");
    expect(second.edition).toEqual({ format: "physical", platform: ["ps5"] });
    expect(second.photos).toHaveLength(1);
  });

  it("选回“不照着”：字段清掉，形态留着", () => {
    expect(baseChosen({ ...withBases, baseId: "e1", edition: { format: "digital", platform: ["steam"] } }, "")).toMatchObject({
      baseId: null,
      edition: { format: "digital" },
    });
  });
});

describe("换类别、改标题", () => {
  it("换了字段不一样的类别：只留下名字、照片、日期、备注、盒子和标签；编辑时还是在这一件上改", () => {
    const now: FormState = {
      ...emptyState("music", BUILT_IN.music),
      id: "item-1",
      mode: "edit",
      title: "一张唱片",
      editionId: "e1",
      workId: "w1",
      tags: ["爵士"],
      common: { acquiredAt: "2024", lostAt: "", notes: "见过的" },
      areaId: "box-1",
    };
    const next = afterCategoryChange(now, "game", game);
    expect(next).toMatchObject({
      id: "item-1",
      category: "game",
      mode: "edit",
      title: "一张唱片",
      tags: ["爵士"],
      common: { acquiredAt: "2024", lostAt: "", notes: "见过的" },
      areaId: "box-1",
    });
    expect(next.edition).toEqual({ format: "physical" });
    expect(next.editionId).toBeUndefined();
    expect(next.workId).toBeUndefined();
  });

  it("新建时改了标题就回到“新建”，选过的东西和版本都忘了；编辑时只是改名", () => {
    const picked: FormState = { ...fresh(), mode: "existing", editionId: "e1", workId: "work-1", title: "旧标题", versionCount: 2 };
    expect(titleChanged(picked, "新标题")).toMatchObject({
      mode: "new",
      editionId: undefined,
      workId: undefined,
      versionCount: 0,
      title: "新标题",
    });
    const editing: FormState = { ...picked, id: "item-1", mode: "edit" };
    expect(titleChanged(editing, "新标题")).toEqual({ ...editing, title: "新标题" });
  });
});
