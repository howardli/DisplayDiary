import { describe, expect, it } from "vitest";
import type { EditionLookup, WorkLookup } from "@/lib/items/types";
import type { Source } from "@/lib/items/source";
import { BUILT_IN } from "@/lib/templates/built-in";
import type { TemplateDef } from "@/lib/templates/definition";
import type { PhotoDraft } from "@/components/item-form/photo/photo-draft";
import {
  afterCategoryChange,
  anotherPicked,
  baseChosen,
  choosingWhileEditing,
  editionPicked,
  editionPickedWhileEditing,
  formatChanged,
  newStarted,
  titleChanged,
  versionRepointed,
  workPicked,
} from "./form-transitions";
import { baseOf, emptyState, type FormState } from "./form-state";

const photo = (mediaId: string): PhotoDraft => ({
  key: mediaId,
  name: "照片",
  mediaId,
  previewUrl: `/media/${mediaId}?size=thumb`,
  status: "done",
});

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
  siblings: 2,
  workCoverMediaId: null,
  workSource: "catalog",
  ...extra,
});

const game = BUILT_IN.game;
const fresh = (): FormState => emptyState("game", game);

describe("选了现成的版本", () => {
  it("作品和版本的信息都从它那里来，照片重新开始，不再照着谁填，藏品层的形态留着", () => {
    const next = {
      ...fresh(),
      title: "旧标题",
      baseId: "base-1",
      item: { format: "digital" },
      ...editionPicked(edition("e1", "catalog", { platform: ["ps5"] })),
    };
    expect(next).toMatchObject({ mode: "existing", editionId: "e1", workId: "work-1", title: "The Witcher 3: Wild Hunt" });
    expect(next.edition).toEqual({ platform: ["ps5"] });
    expect(next.item).toEqual({ format: "digital" });
    expect(next.photos).toEqual([]);
    expect(next.bases).toEqual([]);
    expect(next.baseId).toBeNull();
  });
});

describe("形态（藏品层）", () => {
  const customGame: TemplateDef = {
    ...game,
    item: {
      physical: [
        { key: "shared", label: "通用", kind: "text" },
        { key: "box", label: "成色", kind: "text" },
      ],
      digital: [
        { key: "shared", label: "通用", kind: "text" },
        { key: "account", label: "账号", kind: "text" },
      ],
    },
  };

  it("在实体和数字之间随时切换：照片不动，保留通用字段，清掉不适用新形态的专属字段", () => {
    const now: FormState = {
      ...fresh(),
      mode: "existing",
      editionId: "e1",
      editionSource: "catalog",
      edition: { platform: ["ps5"] },
      item: { format: "physical", shared: "好", box: "全新" },
      photos: [photo("m1")],
      coverKey: "m1",
    };
    const digital = formatChanged(now, customGame, "digital");
    expect(digital.mode).toBe("existing");
    expect(digital.editionId).toBe("e1");
    expect(digital.edition).toEqual({ platform: ["ps5"] });
    expect(digital.item).toEqual({ format: "digital", shared: "好" });
    expect(digital.photos).toEqual([photo("m1")]);
    expect(digital.coverKey).toBe("m1");

    const back = formatChanged({ ...digital, item: { format: "digital", shared: "好", account: "Steam" } }, customGame, "physical");
    expect(back.item).toEqual({ format: "physical", shared: "好" });
  });
});

describe("换版本", () => {
  it("有好几个版本时回到挑版本那一步；只有一个时，照着现在这个填一个新的", () => {
    const now: FormState = { ...fresh(), mode: "existing", editionId: "e1", editionSource: "catalog", edition: { platform: ["ps5"] } };
    expect(anotherPicked({ ...now, versionCount: 3 })).toMatchObject({ mode: "pickVersion", editionId: undefined, edition: {} });
    expect(anotherPicked({ ...now, versionCount: 1 })).toMatchObject({
      mode: "underWork",
      editionId: undefined,
      edition: {},
      bases: [{ editionId: "e1", source: "catalog", attributes: { platform: ["ps5"] } }],
    });
  });

  it("编辑时换到了别的版本上：还是编辑，形态、照片和藏品层字段都留着", () => {
    const now: FormState = {
      ...fresh(),
      id: "item-1",
      mode: "edit",
      editionId: "e1",
      edition: { platform: ["ps5"] },
      photos: [photo("m1")],
      item: { format: "physical", note: "x" },
    };
    const next = versionRepointed(now, edition("e2", "catalog", { platform: ["switch"], region: "jp" }));
    expect(next).toMatchObject({
      id: "item-1",
      mode: "edit",
      editionId: "e2",
      edition: { platform: ["switch"], region: "jp" },
      item: { format: "physical", note: "x" },
    });
    expect(next.photos).toHaveLength(1);
  });
});

describe("照着哪一个填", () => {
  const withBases: FormState = {
    ...fresh(),
    mode: "underWork",
    bases: [
      baseOf(edition("e1", "catalog", { platform: ["steam"], publisher: "Valve" })),
      baseOf(edition("e2", "own", { platform: ["ps5"] })),
    ],
    photos: [photo("m1")],
    item: { format: "digital" },
  };

  it("底子的资料预填进版本层，不动藏品层的形态和照片；选回“不照着”清掉版本字段", () => {
    const next = baseChosen(withBases, "e1");
    expect(next.baseId).toBe("e1");
    expect(next.edition).toEqual({ platform: ["steam"], publisher: "Valve" });
    expect(next.item).toEqual({ format: "digital" });
    expect(next.photos).toHaveLength(1);

    expect(baseChosen(next, "")).toMatchObject({
      baseId: null,
      edition: {},
      item: { format: "digital" },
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
    expect(next.edition).toEqual({});
    expect(next.item).toEqual({ format: "physical" });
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

  it("点了联想底下的“新建《标题》”：名字就是它，是在自己填了，改标题也还是；选了现成的就不算了", () => {
    const picked: FormState = { ...fresh(), mode: "existing", editionId: "e1", workId: "work-1", title: "旧标题" };
    expect(newStarted(picked, "巫师三")).toMatchObject({
      title: "巫师三",
      mode: "new",
      handEntry: true,
      editionId: undefined,
      workId: undefined,
    });
    // 编辑一件还没挂着作品的：只是记下在自己填，别的都不动
    const converting: FormState = { ...fresh(), id: "item-1", mode: "edit", title: "巫师三" };
    expect(newStarted(converting, "巫师三")).toEqual({ ...converting, handEntry: true });
    expect(titleChanged(newStarted(fresh(), "甲"), "乙")).toMatchObject({ title: "乙", handEntry: true });
    const chosen = editionPicked(edition("e1", "catalog", { platform: ["ps5"] }));
    expect({ ...newStarted(fresh(), "甲"), ...chosen }).toMatchObject({ handEntry: false, mode: "existing" });
  });
});

describe("编辑一件还没挂着作品的（自由添加的正要改成书、唱片、游戏）", () => {
  const work = (editionCount: number): WorkLookup => ({
    workId: "work-1",
    title: "The Witcher 3: Wild Hunt",
    templateId: "game",
    templateName: "游戏",
    attributes: { developer: "CDPR" },
    chineseName: null,
    aliases: [],
    coverMediaId: "cover-1",
    source: "catalog",
    editionCount,
    itemCount: 0,
  });
  // 编辑一件自由添加的，正要改成游戏：还没挂在哪个作品上
  const converting = (): FormState => ({
    ...emptyState("other"),
    id: "item-1",
    mode: "edit",
    title: "巫师三",
    photos: [photo("m1")],
    coverKey: "m1",
    common: { acquiredAt: "2024", lostAt: "", notes: "趁着打折买的" },
    areaId: "box-1",
  });

  it("选了一个现成的版本：改挂到它上面，还是修改这一件；照片、备注、盒子都留着", () => {
    const next = editionPickedWhileEditing(
      converting(),
      edition("e1", "catalog", { platform: ["ps5"] }, { workAttributes: { developer: "CDPR" } }),
    );
    expect(next).toMatchObject({
      id: "item-1",
      mode: "edit",
      handEntry: false,
      workId: "work-1",
      editionId: "e1",
      title: "The Witcher 3: Wild Hunt",
      work: { developer: "CDPR" },
      edition: { platform: ["ps5"] },
      photos: [photo("m1")],
      coverKey: "m1",
      common: { notes: "趁着打折买的" },
      areaId: "box-1",
    });
  });

  it("选中的有好几个版本：先进挑版本那一步。标题和基本信息先换成这样东西的，照片留着", () => {
    const next = choosingWhileEditing(converting(), work(3));
    expect(next).toMatchObject({
      id: "item-1",
      mode: "pickVersion",
      workId: "work-1",
      title: "The Witcher 3: Wild Hunt",
      work: { developer: "CDPR" },
      workSource: "catalog",
      photos: [photo("m1")],
      common: { notes: "趁着打折买的" },
    });
    // 挑好了挂上去：还是修改这一件，标题和基本信息就是刚才换上的
    expect(versionRepointed(next, edition("e2", "catalog", { platform: ["switch"] }))).toMatchObject({
      id: "item-1",
      mode: "edit",
      editionId: "e2",
      title: "The Witcher 3: Wild Hunt",
      work: { developer: "CDPR" },
      photos: [photo("m1")],
    });
  });

  it("联想里选中的作品只有一个版本：就在它下面填一个新版本（新建时也是这样），不是在点“新建”自己填", () => {
    expect(workPicked(work(1))).toMatchObject({
      mode: "underWork",
      handEntry: false,
      title: "The Witcher 3: Wild Hunt",
    });
    expect(workPicked(work(3))).toMatchObject({ mode: "pickVersion", bases: [], baseId: null });
  });
});
