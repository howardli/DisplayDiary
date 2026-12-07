import { describe, expect, it } from "vitest";
import { albumType, editionNameOf, toMusicWork, toMusicRelease, withEditionName } from "./music-release.ts";
import type { DoubanMusic } from "./music.ts";

const subject = (overrides: Partial<DoubanMusic> = {}): DoubanMusic => ({
  subjectId: "1",
  title: "范特西",
  originalTitle: null,
  artist: "周杰伦",
  releaseDate: "2001-09-14",
  descriptors: ["专辑", "CD"],
  genre: null,
  coverUrl: null,
  rating: null,
  votes: 100_000,
  rank: null,
  tags: [],
  ...overrides,
});

describe("说明里的专辑类型", () => {
  it("常见的几种写法各归各类，取说明里第一项是类型的", () => {
    expect(albumType(["专辑", "CD"])).toBe("album");
    expect(albumType(["專輯"])).toBe("album");
    expect(albumType(["Album", "Vinyl"])).toBe("album");
    expect(albumType(["单曲", "Audio CD"])).toBe("single");
    expect(albumType(["Single / Import", "Audio CD"])).toBe("single");
    expect(albumType(["EP"])).toBe("ep");
    expect(albumType(["选集", "CD"])).toBe("compilation");
    expect(albumType(["Soundtrack", "Audio CD"])).toBe("soundtrack");
    expect(albumType(["Live", "CD"])).toBe("live");
    // 少见的在前头：原声专辑是原声，精选专辑是选集
    expect(albumType(["原声专辑"])).toBe("soundtrack");
    expect(albumType(["精选专辑"])).toBe("compilation");
    // 第一项不是类型就往后找：Import、Enhanced 这些是版本和地区的说明
    expect(albumType(["Import", "Enhanced", "专辑", "Audio CD"])).toBe("album");
  });

  it("看不出来的、什么都没写的，是 null", () => {
    expect(albumType([])).toBeNull();
    expect(albumType(["CD", "Import"])).toBeNull();
  });
});

describe("一个条目作为作品", () => {
  it("标题、艺术家、专辑类型、首发年份、流派都是条目上写的，热度是评价人数", () => {
    expect(toMusicRelease(subject({ genre: "流行" })).work).toEqual({
      title: "范特西",
      attributes: { artist: "周杰伦", albumType: "album", firstReleaseYear: 2001, genre: "流行" },
      popularity: 100_000,
      chineseName: null,
      aliases: [],
    });
    // 都没写的就没有这几栏
    expect(toMusicWork(subject({ descriptors: [], releaseDate: null })).attributes).toEqual({ artist: "周杰伦" });
    // 日期只写到年的也算得出年份；认不出的当作没有（存进数据库时没有这一栏，这里只是值是 undefined）
    expect(toMusicWork(subject({ releaseDate: "2003" })).attributes.firstReleaseYear).toBe(2003);
    expect(toMusicWork(subject({ releaseDate: "大概零三年" })).attributes.firstReleaseYear).toBeUndefined();
    expect(toMusicWork(subject({ releaseDate: null })).attributes.firstReleaseYear).toBeUndefined();
    // 没有艺术家的，作品上就没有艺术家这一栏
    expect(toMusicWork(subject({ artist: null })).attributes.artist).toBeUndefined();
  });

  it("还没有人评价时热度是 null，不是 0", () => {
    expect(toMusicWork(subject({ votes: 0 })).popularity).toBeNull();
    expect(toMusicWork(subject({ votes: null })).popularity).toBeNull();
    expect(toMusicWork(subject({ votes: 3 })).popularity).toBe(3);
  });

  it("别名是条目页上的“又名”：记在又名里的就是别名，和标题同是一种文字的、另一种文字的、只是在标题后面加了一段的都收", () => {
    expect(
      toMusicWork(subject({ title: "How To Train Your Dragon", artist: "John Powell", originalTitle: "驯龙记 电影原声" })).aliases,
    ).toEqual(["驯龙记 电影原声"]);
    // 标题带汉字的，外文的又名和中文的又名都是别名；不挑中文名
    const qilixiang = toMusicWork(subject({ title: "七里香", originalTitle: "Common Jasmine Orange / 夏天的味道" }));
    expect(qilixiang.chineseName).toBeNull();
    expect(qilixiang.aliases).toEqual(["Common Jasmine Orange", "夏天的味道"]);
    // 在标题后面加了一段的、只是标题里的一截的，豆瓣记在又名里就照收
    expect(toMusicWork(subject({ title: "LOVE SHOT", originalTitle: "LOVE SHOT 5辑 Repackage" })).aliases).toEqual([
      "LOVE SHOT 5辑 Repackage",
    ]);
    expect(toMusicWork(subject({ title: "First Love (初恋)", originalTitle: "初恋" })).aliases).toEqual(["初恋"]);
    // 和标题一模一样的、只差写法的也照收：豆瓣上就有人把名字又写进了又名
    expect(toMusicWork(subject({ title: "Viva La Vida", originalTitle: "Viva La Vida / 玩酷人生" })).aliases).toEqual([
      "Viva La Vida",
      "玩酷人生",
    ]);
    // 没有又名就没有别名
    expect(toMusicWork(subject()).aliases).toEqual([]);
  });

  it("拿斜杠隔着的几个名字是几个别名，分开算；整个又名连着出现在标题里的不切", () => {
    expect(
      toMusicWork(subject({ title: "Drive", originalTitle: "亡命驾驶 / Drive (Original Motion Picture Soundtrack)" })).aliases,
    ).toEqual(["亡命驾驶", "Drive (Original Motion Picture Soundtrack)"]);
    // 一个自己带着斜杠的名字
    expect(
      toMusicWork(
        subject({
          title: "Fate / stay night EDテーマソング「あなたがいた森」",
          originalTitle: "Fate / stay night ED",
        }),
      ).aliases,
    ).toEqual(["Fate / stay night ED"]);
    // 同一个名字只记一次
    expect(toMusicWork(subject({ originalTitle: "Fantasy /  fantasy" })).aliases).toEqual(["Fantasy"]);
  });

  it("又名照原样记，不改写、不挑：“孙燕姿同名专辑”就是这个别名；写进原始资料的又是去掉多余空白以后的", () => {
    expect(toMusicWork(subject({ title: "Yan Zi", originalTitle: "孙燕姿同名专辑" })).aliases).toEqual(["孙燕姿同名专辑"]);
    const release = toMusicRelease(subject({ originalTitle: "Still  Fantasy" }));
    expect(release.raw.originalTitle).toBe("Still Fantasy");
    expect(release.work.aliases).toEqual(["Still Fantasy"]);
  });
});

describe("版本名", () => {
  it("条目的标题和作品的不一样时就是条目的标题；只差写法的（标点、空白、大小写）没有版本名", () => {
    expect(editionNameOf("范特西 (再版)", "范特西")).toBe("范特西 (再版)");
    expect(editionNameOf("La La Land (Original Motion Picture Soundtrack)", "爱乐之城：电影原声带")).toBe(
      "La La Land (Original Motion Picture Soundtrack)",
    );
    expect(editionNameOf("Hopes and  fears", "Hopes And Fears")).toBeUndefined();
    expect(editionNameOf("范特西", "范特西")).toBeUndefined();
    // 没有标题的（很早以前导进来的）不算
    expect(editionNameOf("", "范特西")).toBeUndefined();
  });

  it("withEditionName：给版本层的资料加上版本名，不对的去掉，别的字段不动", () => {
    const edition = { format: "physical", mediaFormat: "cd" };
    expect(withEditionName(edition, "范特西 (再版)", "范特西")).toEqual({ ...edition, editionName: "范特西 (再版)" });
    // 原来存的版本名对不上了（作品的标题改成了和条目一样）：去掉
    expect(withEditionName({ ...edition, editionName: "旧的名字" }, "范特西", "范特西")).toEqual(edition);
    // 资料里没有标题的不去动
    expect(withEditionName(edition, undefined, "范特西")).toEqual(edition);
  });
});
