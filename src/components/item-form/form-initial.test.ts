import { describe, expect, it } from "vitest";
import type { EditionLookup, ItemDetail, WorkLookup } from "@/lib/items/types";
import type { Source } from "@/lib/items/source";
import { initialFromDetail, initialFromEdition, initialFromWork } from "./form-initial";

// 联想里或挑版本时的一个版本
const found = (extra: Partial<EditionLookup> = {}): EditionLookup => ({
  editionId: "e1",
  source: "catalog",
  editionAttributes: { platform: ["switch"] },
  workId: "work-1",
  workTitle: "The Witcher 3: Wild Hunt",
  workAttributes: { developer: "CD PROJEKT RED" },
  workChineseName: "巫师 3",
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

const work = (editionCount: number): WorkLookup => ({
  workId: "work-1",
  title: "The Witcher 3: Wild Hunt",
  chineseName: "巫师 3",
  aliases: ["Witcher 3"],
  templateId: "game",
  templateName: "游戏",
  attributes: { developer: "CD PROJEKT RED" },
  coverMediaId: "cover-work",
  source: "catalog",
  editionCount,
  itemCount: 5,
});

// 一件藏品的详情。表里的一行有很多列，这里只写用得上的
const detail = (extra: Partial<ItemDetail> = {}): ItemDetail =>
  ({
    item: {
      id: "item-1",
      category: "game",
      title: "巫师 3",
      attributes: { editionName: "年度版" },
      areaId: "box-1",
      acquiredAt: "2023-05-12",
      lostAt: null,
      notes: "书房",
    },
    category: null,
    edition: { id: "edition-1", attributes: { platform: ["ps5"] }, ownerSpaceId: null },
    work: { id: "work-1", attributes: { developer: "CD PROJEKT RED" }, chineseName: "巫师 3", aliases: ["W3"], ownerSpaceId: "space-1" },
    photos: [{ id: "m-1", isCover: true }, { id: "m-2", isCover: false }],
    tags: [{ id: "t-1", name: "新手" }],
    editionCover: { id: "cover-edition" },
    workCover: null,
    area: { id: "box-1", name: "游戏" },
    outgoing: [
      { type: "remake_of", workId: "work-9", title: "旧作" },
      { type: "认不出的关系", workId: "work-8", title: "不认识的" },
    ],
    incoming: [],
    editionUseCount: 2,
    ...extra,
  }) as unknown as ItemDetail;

describe("带着搜到的版本进表单", () => {
  it("作品和版本都是现成的，已经拍好的照片第一张当主图", () => {
    const initial = initialFromEdition(found(), "game", ["p-1", "p-2"]);
    expect(initial).toMatchObject({
      category: "game",
      mode: "existing",
      title: "The Witcher 3: Wild Hunt",
      editionId: "e1",
      workId: "work-1",
      work: { developer: "CD PROJEKT RED" },
      workChineseName: "巫师 3",
      edition: { platform: ["switch"] },
      workSource: "catalog",
      editionSource: "catalog",
      versionCount: 2,
    });
    expect(initial.photos).toEqual([
      { mediaId: "p-1", isCover: true },
      { mediaId: "p-2", isCover: false },
    ]);
    expect(initial.existingUse).toBeUndefined();
  });

  it("封面：目录里的版本用它的封面，自己填的版本只认它自己原来就有的那一张", () => {
    const catalog = found({ coverMediaId: "cover-1" });
    expect(initialFromEdition(catalog, "game").editionCoverMediaId).toBe("cover-1");

    const own = (ownCoverMediaId: string | null): EditionLookup =>
      found({ source: "own" as Source, workSource: "own" as Source, coverMediaId: "cover-1", ownCoverMediaId });
    expect(initialFromEdition(own("own-cover"), "game").editionCoverMediaId).toBe("own-cover");
    expect(initialFromEdition(own(null), "game").editionCoverMediaId).toBeUndefined();
  });

  it("这个版本已经有藏品在用：带着有几件、最近的是哪一件", () => {
    const initial = initialFromEdition(found({ itemCount: 3, latestItemId: "item-9" }), "game");
    expect(initial.existingUse).toEqual({ count: 3, itemId: "item-9" });
  });
});

describe("带着搜到的作品进表单", () => {
  it("它有好几个版本：先挑是哪一个，挑好之前版本那层空着", () => {
    const editions = [found(), found({ editionId: "e2" })];
    const initial = initialFromWork(work(3), "game", ["p-1"], editions);
    expect(initial).toMatchObject({
      mode: "pickVersion",
      title: "The Witcher 3: Wild Hunt",
      workId: "work-1",
      workSource: "catalog",
      work: { developer: "CD PROJEKT RED" },
      workAliases: ["Witcher 3"],
      coverMediaId: "cover-work",
      versionCount: 3,
    });
    expect(initial.editions).toBe(editions);
    expect(initial.edition).toEqual({});
    expect(initial.photos).toEqual([{ mediaId: "p-1", isCover: true }]);
  });

  it("在它下面新填一个版本", () => {
    const initial = initialFromWork(work(1), "game");
    expect(initial.mode).toBe("underWork");
    expect(initial.editions).toEqual([]);
  });
});

describe("编辑一件已有的藏品", () => {
  it("藏品自己的资料、字段、照片、标签都带进表单", () => {
    const initial = initialFromDetail(detail());
    expect(initial).toMatchObject({
      id: "item-1",
      category: "game",
      mode: "edit",
      title: "巫师 3",
      editionId: "edition-1",
      workId: "work-1",
      work: { developer: "CD PROJEKT RED" },
      workChineseName: "巫师 3",
      workAliases: ["W3"],
      edition: { platform: ["ps5"] },
      item: { editionName: "年度版" },
      tags: ["新手"],
      editionCoverMediaId: "cover-edition",
      coverMediaId: "cover-edition",
      areaId: "box-1",
      common: { acquiredAt: "2023-05-12", lostAt: "", notes: "书房" },
    });
    expect(initial.photos).toEqual([
      { mediaId: "m-1", isCover: true },
      { mediaId: "m-2", isCover: false },
    ]);
  });

  it("来源只看归属：目录里的版本只能引用，自己录的作品能改", () => {
    expect(initialFromDetail(detail())).toMatchObject({ workSource: "own", editionSource: "catalog" });
    const ownEdition = { id: "edition-2", attributes: {}, ownerSpaceId: "space-1" };
    expect(initialFromDetail(detail({ edition: ownEdition as never, work: null }))).toMatchObject({
      workSource: "catalog",
      editionSource: "own",
      editionId: "edition-2",
      workId: undefined,
      work: {},
      workAliases: [],
    });
  });

  it("关联只带认识的那几种；认不出的不进表单", () => {
    expect(initialFromDetail(detail()).relations).toEqual([
      { type: "remake_of", toWorkId: "work-9", toWorkTitle: "旧作" },
    ]);
  });

  it("作品卡上的图：有作品的图用它的，没有再用这个版本的封面，两样都没有就是没有", () => {
    expect(initialFromDetail(detail()).coverMediaId).toBe("cover-edition");
    expect(initialFromDetail(detail({ workCover: { id: "cover-work" } as never })).coverMediaId).toBe("cover-work");
    const bare = detail({ workCover: null, editionCover: null });
    expect(initialFromDetail(bare).coverMediaId).toBeNull();
    expect(initialFromDetail(bare).editionCoverMediaId).toBeUndefined();
  });

  it("自由添加的旧藏品：没有作品和版本，空着的入手日期、备注写成空串", () => {
    const initial = initialFromDetail(
      detail({
        item: { ...detail().item, acquiredAt: null, notes: null, areaId: null },
        edition: null,
        work: null,
        editionCover: null,
      }),
    );
    expect(initial).toMatchObject({
      editionId: undefined,
      workId: undefined,
      edition: {},
      areaId: undefined,
      common: { acquiredAt: "", lostAt: "", notes: "" },
    });
  });
});
