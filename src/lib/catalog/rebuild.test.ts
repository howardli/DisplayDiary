import { describe, expect, it } from "vitest";
import {
  bookWork,
  planBinding,
  planMusic,
  planWork,
  type MusicState,
  type WorkState,
} from "./rebuild.ts";

// 一个唱片的版本当初导进来时的样子：版本层是空的，那一行没写流派、最后一段是介质，被当成了流派。
// 没给 work：它挂在一个名下有好几个条目的作品下，作品不跟着这一个条目重算（迁移 0023 以后目录里没有这样的了，这里防的是万一）
const imported: MusicState = {
  editionId: "e1",
  rowId: "r1",
  subjectId: "1406522",
  raw: {
    title: "范特西",
    originalTitle: null,
    artist: "周杰伦",
    releaseDate: "2001年9月14日",
    descriptors: ["专辑"],
    genre: "CD",
    tags: ["流行"],
    rating: 9.2,
    votes: 100_000,
    rank: 15,
    subjectUrl: "https://music.douban.com/subject/1406522/",
    coverUrl: null,
  },
  attributes: {},
  workTitle: "范特西",
};

describe("唱片按现在的规则重算", () => {
  it("流派挪回说明，版本层补上形态、媒体格式、发行日期", () => {
    const plan = planMusic(imported)!;
    expect(plan.changes.map((change) => change.field)).toEqual([
      "raw.descriptors",
      "raw.genre",
      "edition.format",
      "edition.mediaFormat",
      "edition.releaseDate",
    ]);
    expect(plan.next.attributes).toEqual({
      format: "physical",
      mediaFormat: "cd",
      releaseDate: "2001-09-14",
    });
    expect(plan.next.raw).toMatchObject({ descriptors: ["专辑", "CD"], genre: null });
    expect(plan.editionId).toBe("e1");
    expect(plan.rowId).toBe("r1");
    expect(plan.next.work).toBeUndefined();
  });

  it("版本名按作品的标题算：条目的标题和作品的不一样时，版本名是条目的标题", () => {
    const retitled = { ...imported, raw: { ...imported.raw, title: "范特西 (再版)" } };
    expect(planMusic(retitled)!.next.attributes).toMatchObject({ editionName: "范特西 (再版)" });
    // 挂在标题是《范特西 (再版)》的作品下：两边一样，没有版本名
    expect(planMusic({ ...retitled, workTitle: "范特西 (再版)" })!.next.attributes).not.toHaveProperty("editionName");
    // 原来存的版本名对不上了：去掉，别的字段不动
    const plan = planMusic(imported)!;
    const stale = { ...imported, raw: plan.next.raw, attributes: { ...plan.next.attributes, editionName: "范特西 (再版)" } };
    expect(planMusic(stale)!.changes).toEqual([
      { field: "edition.editionName", before: "范特西 (再版)", after: undefined },
    ]);
  });

  it("套过一遍、照算出来的样子存回去以后，再算一遍什么都不用改", () => {
    const plan = planMusic(imported)!;
    expect(planMusic({ ...imported, attributes: plan.next.attributes, raw: plan.next.raw })).toBeNull();
  });

  it("原始资料里没有唱片名的重算不了", () => {
    expect(planMusic({ ...imported, raw: {} })).toBeNull();
  });
});

describe("作品跟着条目重算", () => {
  // 名下就这一个条目的作品，现在存着的资料和条目上写的不一样
  const work: WorkState = {
    workId: "w1",
    title: "范特西",
    attributes: { artist: "周杰倫", genre: "流行" },
    popularity: 100_000,
    chineseName: null,
    aliases: [],
    checked: false,
  };
  const artistChanges = [
    { field: "work.artist", before: "周杰倫", after: "周杰伦" },
    { field: "work.genre", before: "流行", after: undefined },
    { field: "work.albumType", before: undefined, after: "album" },
    { field: "work.firstReleaseYear", before: undefined, after: 2001 },
  ];

  it("唱片的版本重算时，它的作品也换成条目上写的：标题、艺术家、专辑类型、首发年份、流派", () => {
    const plan = planMusic({ ...imported, work })!;
    expect(plan.changes.slice(0, 5).map((change) => change.field)).toEqual([
      "raw.descriptors",
      "raw.genre",
      "edition.format",
      "edition.mediaFormat",
      "edition.releaseDate",
    ]);
    expect(plan.changes.slice(5)).toEqual(artistChanges);
    expect(plan.next.work).toEqual({
      workId: "w1",
      changes: artistChanges.map(({ field, ...change }) => ({ ...change, field: field.slice("work.".length) })),
      set: { attributes: { artist: "周杰伦", albumType: "album", firstReleaseYear: 2001 } },
    });
  });

  it("连着作品套过一遍、照算出来的样子存回去以后，再算一遍什么都不用改", () => {
    const plan = planMusic({ ...imported, work })!;
    expect(
      planMusic({
        ...imported,
        attributes: plan.next.attributes,
        raw: plan.next.raw,
        work: { ...work, attributes: plan.next.work!.set.attributes! },
      }),
    ).toBeNull();
  });

  it("作品改了标题，版本名按改了以后的标题算", () => {
    const retitled = { ...imported, raw: { ...imported.raw, title: "范特西 (再版)" } };
    // 先按挂在《范特西》下的样子存着：版本名是条目的标题
    const stored = planMusic(retitled)!.next.attributes;
    expect(stored).toMatchObject({ editionName: "范特西 (再版)" });
    const plan = planMusic({
      ...retitled,
      raw: planMusic(retitled)!.next.raw,
      attributes: stored,
      work: { ...work, title: "范特西" },
    })!;
    expect(plan.next.work!.set.title).toBe("范特西 (再版)");
    // 条目的标题成了作品的标题：版本名去掉了
    expect(plan.changes[0]).toEqual({ field: "edition.editionName", before: "范特西 (再版)", after: undefined });
    expect(plan.next.attributes).not.toHaveProperty("editionName");
  });

  it("作品什么都不用改时，版本照常重算，计划里没有作品", () => {
    const plan = planMusic({
      ...imported,
      work: { ...work, attributes: { artist: "周杰伦", albumType: "album", firstReleaseYear: 2001 } },
    })!;
    expect(plan.changes.map((change) => change.field)).toEqual([
      "raw.descriptors",
      "raw.genre",
      "edition.format",
      "edition.mediaFormat",
      "edition.releaseDate",
    ]);
    expect(plan.next.work).toBeUndefined();
  });

  it("热度是条目上的评价人数；别的叫法给了才比，人工核对过的不动", () => {
    const facts = { title: "范特西", attributes: work.attributes };
    expect(planWork(work, { ...facts, popularity: 100_000 })).toBeNull();
    expect(planWork(work, { ...facts, popularity: 120_000 })).toEqual({
      workId: "w1",
      changes: [{ field: "popularity", before: 100_000, after: 120_000 }],
      set: { popularity: 120_000 },
    });
    expect(planWork(work, { ...facts, popularity: null })).toMatchObject({ set: { popularity: null } });

    const named = { ...facts, chineseName: null, aliases: ["Fantasy"] };
    expect(planWork(work, named)).toEqual({
      workId: "w1",
      changes: [{ field: "aliases", before: [], after: ["Fantasy"] }],
      set: { aliases: ["Fantasy"] },
    });
    expect(planWork({ ...work, checked: true }, named)).toBeNull();
  });

  it("标题变了也写进去", () => {
    expect(planWork(work, { title: "范特西 (再版)", attributes: work.attributes })).toEqual({
      workId: "w1",
      changes: [{ field: "title", before: "范特西", after: "范特西 (再版)" }],
      set: { title: "范特西 (再版)" },
    });
  });
});

describe("书的装帧归到模板里的写法上", () => {
  it("归得上的换掉，别的字段不动", () => {
    expect(planBinding("e1", { format: "physical", binding: "平装16开", publisher: "某社" })).toEqual({
      editionId: "e1",
      before: "平装16开",
      after: "paperback",
      attributes: { format: "physical", binding: "paperback", publisher: "某社" },
    });
    expect(planBinding("e1", { binding: "Mass Market Paperback" })).toMatchObject({ after: "paperback" });
  });

  it("写的不是装帧的去掉这个字段", () => {
    expect(planBinding("e1", { binding: "32开" })).toEqual({
      editionId: "e1",
      before: "32开",
      after: null,
      attributes: {},
    });
  });

  it("已经是归好的写法的、没有装帧的，不用改", () => {
    expect(planBinding("e1", { binding: "paperback" })).toBeNull();
    expect(planBinding("e1", { binding: "盒装" })).toBeNull();
    expect(planBinding("e1", {})).toBeNull();
    expect(planBinding("e1", { binding: null })).toBeNull();
  });
});

describe("书的作品按条目重算", () => {
  it("标题和作者是条目页上写的；原始资料里没有书名的算不了", () => {
    expect(bookWork({ title: "围城", author: "钱锺书", publisher: "人民文学出版社" })).toEqual({
      title: "围城",
      attributes: { author: "钱锺书" },
    });
    expect(bookWork({ title: "围城", author: null })).toEqual({ title: "围城", attributes: {} });
    expect(bookWork({ author: "某人" })).toBeNull();
  });

  it("作品跟着条目换标题和作者。书不记别的叫法，这一项不给：作品上原来的不动", () => {
    const work: WorkState = {
      workId: "w2",
      title: "围城：钱锺书代表作",
      attributes: {},
      popularity: 20_000,
      chineseName: null,
      aliases: [],
      checked: false,
    };
    expect(planWork(work, bookWork({ title: "围城", author: "钱锺书" })!)).toEqual({
      workId: "w2",
      changes: [
        { field: "title", before: "围城：钱锺书代表作", after: "围城" },
        { field: "author", before: undefined, after: "钱锺书" },
      ],
      set: { title: "围城", attributes: { author: "钱锺书" } },
    });
    // 热度不从原始资料里重算，原来的不动
    expect(planWork(work, bookWork({ title: "围城：钱锺书代表作" })!)).toBeNull();
  });
});
