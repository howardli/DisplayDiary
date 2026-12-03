import { describe, expect, it } from "vitest";
import type { Attributes } from "../templates/validation.ts";
import { toEditions, type LaunchBoxEntry } from "./launchbox.ts";
import {
  archiveFingerprint,
  changedKeys,
  detailLines,
  inFullScope,
  needDownload,
  planSync,
  readRemoteArchive,
  rememberUncovered,
  retryDue,
  skipUncovered,
  summaryLine,
  type RemoteArchive,
  type Uncovered,
} from "./launchbox-sync.ts";
import type { CatalogEditionInput, ImportedState } from "./store.ts";

const entry = (game: Partial<LaunchBoxEntry>): LaunchBoxEntry => {
  return {
    databaseId: "1",
    name: "Game",
    platform: "Windows",
    releaseType: "Released",
    releaseDate: null,
    releaseYear: null,
    developer: null,
    publisher: null,
    genres: null,
    esrb: null,
    maxPlayers: null,
    cooperative: null,
    rating: null,
    ratingCount: 0,
    overview: null,
    videoUrl: null,
    wikipediaUrl: null,
    steamAppId: null,
    covers: [],
    ...game,
  };
};

const computer = entry({
  databaseId: "20952",
  name: "Grand Theft Auto V",
  platform: "Windows",
  ratingCount: 829,
  rating: 4.3,
  releaseDate: "2015-04-14",
  overview: "An open world action game.",
  covers: [{ fileName: "na.jpg", region: "North America" }],
});
const playstation = entry({
  databaseId: "218978",
  name: "Grand Theft Auto V",
  platform: "Sony Playstation 5",
  ratingCount: 15,
  releaseYear: 2022,
  covers: [{ fileName: "jp.jpg", region: "Japan" }],
});
const playstation3 = entry({
  databaseId: "7917",
  name: "Grand Theft Auto V",
  platform: "Sony Playstation 3",
  ratingCount: 60,
  releaseDate: "2013-09-17",
});

const editions = (...games: LaunchBoxEntry[]) => toEditions(games, "13353");

/**
 * 假装这些版本已经按 importEdition 的规矩写进目录了，交出目录里存着的样子的状态。
 * covers 为 false 时封面都没有下到。
 */
function stored(inputs: CatalogEditionInput[], covers = true): ImportedState {
  const state: ImportedState = {
    editionIds: [],
    workOf: new Map(),
    works: new Map(),
    editions: new Map(),
    coverUrls: new Map(),
  };
  for (const edition of inputs) {
    const editionId = `edition-${edition.externalId}`;
    state.editionIds.push(edition.externalId);
    state.editions.set(edition.externalId, {
      id: editionId,
      attributes: structuredClone(edition.attributes) as Attributes,
      raw: structuredClone(edition.raw),
    });
    if (covers && edition.coverUrl) state.coverUrls.set(editionId, edition.coverUrl);
    if (!state.works.has(edition.workExternalId)) {
      state.works.set(edition.workExternalId, {
        id: `work-${edition.workExternalId}`,
        title: edition.work.title,
        attributes: structuredClone(edition.work.attributes),
        aliases: [...edition.work.aliases],
        popularity: edition.work.popularity,
        raw: structuredClone(edition.work.raw),
      });
      for (const id of edition.work.raw.databaseIds as string[]) {
        state.workOf.set(String(id), edition.workExternalId);
      }
    }
    if (covers && edition.workCoverUrl) {
      state.coverUrls.set(`work-${edition.workExternalId}`, edition.workCoverUrl);
    }
  }
  return state;
}

const labels = (inputs: CatalogEditionInput[]) => inputs.map((edition) => edition.externalId);

describe("全量的范围", () => {
  const categories = new Map([
    ["Nintendo Switch", "Consoles"],
    ["Nintendo Game Boy", "Handhelds"],
    ["Commodore 64", "Computers"],
    ["Arcade", "Arcade"],
  ]);
  const game = (platform: string, extra: Partial<LaunchBoxEntry> = {}) =>
    entry({ platform, covers: [{ fileName: "a.jpg", region: null }], ...extra });

  it("主机、掌机、Windows 和 Mac 上的要；别的电脑、街机、没归类的不要", () => {
    expect(inFullScope(game("Nintendo Switch"), categories)).toBe(true);
    expect(inFullScope(game("Nintendo Game Boy"), categories)).toBe(true);
    expect(inFullScope(game("Windows"), categories)).toBe(true);
    expect(inFullScope(game("Apple Mac OS"), categories)).toBe(true);
    expect(inFullScope(game("Commodore 64"), categories)).toBe(false);
    expect(inFullScope(game("Arcade"), categories)).toBe(false);
    expect(inFullScope(game("MS-DOS"), categories)).toBe(false);
  });

  it("只要正式发行的，没填类型的也算；没有封面的不要", () => {
    expect(inFullScope(game("Windows", { releaseType: "Homebrew" }), categories)).toBe(false);
    expect(inFullScope(game("Windows", { releaseType: null }), categories)).toBe(true);
    expect(inFullScope(game("Windows", { covers: [] }), categories)).toBe(false);
  });
});

describe("哪些地方不一样", () => {
  it("一层一层报出键的名字，数组只报自己；指定的键不看", () => {
    expect(changedKeys({ a: 1, b: { x: 1, y: [1] } }, { a: 1, b: { x: 2, y: [1, 2] }, c: null })).toEqual([
      "b.x",
      "b.y",
      "c",
    ]);
    // 值是 undefined 的键等于没有
    expect(changedKeys({ a: undefined, b: 1 }, { b: 1 })).toEqual([]);
    expect(changedKeys({ rating: 4, ratingCount: 9 }, { rating: 5, ratingCount: 10 }, new Set(["rating", "ratingCount"]))).toEqual([]);
  });
});

describe("有没有新的压缩包", () => {
  const archive = (extra: Partial<RemoteArchive> = {}): RemoteArchive => ({
    etag: '"1dd816a093a8c0a"',
    lastModified: "Tue, 01 Dec 2026 08:00:42 GMT",
    length: 111148298,
    ...extra,
  });
  const known = archiveFingerprint(archive());

  it("从响应头里读出 ETag、Last-Modified 和大小；没有的是 null", () => {
    expect(
      readRemoteArchive(
        new Headers({
          etag: '"1dd816a093a8c0a"',
          "last-modified": "Tue, 01 Dec 2026 08:00:42 GMT",
          "content-length": "111148298",
        }),
      ),
    ).toEqual(archive());
    expect(readRemoteArchive(new Headers())).toEqual({ etag: null, lastModified: null, length: null });
    expect(readRemoteArchive(new Headers({ "content-length": "abc" }))).toMatchObject({ length: null });
  });

  it("三个值里变了一个就是新的一份", () => {
    expect(archiveFingerprint(archive({ etag: '"abc"' })) === known).toBe(false);
    expect(archiveFingerprint(archive({ length: 111148299 })) === known).toBe(false);
    expect(archiveFingerprint(archive({ etag: null })) === known).toBe(false);
    // 同一份压缩包，响应头每次都一样，指纹也就一样
    expect(archiveFingerprint(archive())).toBe(known);
  });

  it("和上次记下的一样就不下；查不到服务器上是什么样，先用本地那份", () => {
    expect(needDownload(archive(), known, false)).toBe(false);
    expect(needDownload(null, known, false)).toBe(false);
    expect(needDownload(null, null, false)).toBe(false);
  });

  it("服务器上换了新的一份就下，哪怕本地那份的大小碰巧一样", () => {
    expect(needDownload(archive({ etag: '"new"' }), known, true)).toBe(true);
    expect(needDownload(archive({ length: 111148999 }), known, false)).toBe(true);
  });

  it("第一次运行没记过指纹：本地那份的大小对得上就当它是同一份，对不上或者没有就下", () => {
    expect(needDownload(archive(), null, true)).toBe(false);
    expect(needDownload(archive(), null, false)).toBe(true);
  });
});

describe("和目录里已有的比对", () => {
  it("什么都没变：一个都不用写", () => {
    const plan = planSync(editions(computer, playstation), stored(editions(computer, playstation)), {
      skipCover: false,
    });

    expect(plan.todo).toEqual([]);
    expect(plan).toMatchObject({ created: [], changed: [], covers: [], kept: 2, ratings: new Map() });
  });

  it("库里没有的版本要新建；作品多了一个版本，首发年份跟着变，在它的第一个版本上写", () => {
    const plan = planSync(
      editions(computer, playstation, playstation3),
      stored(editions(computer, playstation)),
      { skipCover: false },
    );

    expect(labels(plan.created)).toEqual(["7917:edition"]);
    expect(plan.changed.map(({ edition, fields }) => [labels([edition]), fields])).toEqual([
      [
        ["20952:edition"],
        ["作品：attributes.firstReleaseYear", "作品：raw.databaseIds", "作品：raw.platforms"],
      ],
    ]);
    // 先写排头的那个版本（带着作品），再新建
    expect(labels(plan.todo)).toEqual(["20952:edition", "7917:edition"]);
    expect(plan.kept).toBe(1);
  });

  it("资料变了才写：作品只在它的第一个版本上报，没变的版本不写", () => {
    const plan = planSync(
      editions(
        { ...computer, overview: "An open world action-adventure game." },
        { ...playstation, releaseYear: 2023 },
      ),
      stored(editions(computer, playstation)),
      { skipCover: false },
    );

    expect(plan.changed.map(({ edition, fields }) => [labels([edition]), fields])).toEqual([
      [["20952:edition"], ["作品：raw.overview"]],
      [["218978:edition"], ["版本：raw.releaseYear"]],
    ]);
    expect(plan.kept).toBe(0);
    expect(plan.ratings.size).toBe(0);
  });

  it("只变了评分不算变了，只记下来刷热度", () => {
    const plan = planSync(
      editions({ ...computer, rating: 4.5, ratingCount: 900 }, playstation),
      stored(editions(computer, playstation)),
      { skipCover: false },
    );

    expect(plan).toMatchObject({ created: [], changed: [], covers: [], kept: 2 });
    expect([...plan.ratings]).toEqual([["13353", 900]]);
  });

  it("封面缺着的补上，带着作品封面的那个版本也要写", () => {
    const plan = planSync(editions(computer, playstation), stored(editions(computer, playstation), false), {
      skipCover: false,
    });

    expect(labels(plan.covers)).toEqual(["20952:edition", "218978:edition"]);
  });

  it("来源换了图的重新下载，算封面换了、不算资料变了；没换的不动", () => {
    const known = stored(editions(computer, playstation));
    const plan = planSync(
      editions(computer, { ...playstation, covers: [{ fileName: "jp2.jpg", region: "Japan" }] }),
      known,
      { skipCover: false },
    );

    expect(labels(plan.covers)).toEqual(["218978:edition"]);
    expect(plan.changed).toEqual([]);
    expect(plan.kept).toBe(1);
  });

  it("版本的封面都在、作品的封面缺着：只在带着作品封面的那个版本上补", () => {
    const known = stored(editions(computer, playstation));
    known.coverUrls.delete("work-13353");

    const plan = planSync(editions(computer, playstation), known, { skipCover: false });

    expect(labels(plan.covers)).toEqual(["20952:edition"]);
  });

  it("加了 --no-covers 就不看封面", () => {
    const plan = planSync(editions(computer, playstation), stored(editions(computer, playstation), false), {
      skipCover: true,
    });

    expect(plan.covers).toEqual([]);
    expect(plan.kept).toBe(2);
  });
});

describe("报出来", () => {
  const base = editions(computer, playstation);

  it("一句话汇总；只有热度变了、有条目没有了的时候才提", () => {
    const same = planSync(base, stored(base), { skipCover: false });
    expect(summaryLine(same, 0)).toBe(
      "新导入 0 个版本，资料变了 0 个，封面要补或要换 0 个，2 个没变",
    );

    const rated = planSync(editions({ ...computer, ratingCount: 900 }, playstation), stored(base), {
      skipCover: false,
    });
    expect(summaryLine(rated, 2)).toBe(
      "新导入 0 个版本，资料变了 0 个，封面要补或要换 0 个，2 个没变；只有热度变了的作品 1 个；2 个条目在新数据里没有了，保持原样",
    );
  });

  it("预演的清单每类最多列几个，多了只报数量；没有的类不列", () => {
    const plan = planSync(
      editions(computer, { ...playstation, releaseYear: 2023 }, playstation3),
      stored(base),
      { skipCover: false },
    );

    expect(detailLines(plan)).toEqual([
      "新导入（1 个）：",
      "  Grand Theft Auto V · PS3",
      "资料变了（2 个）：",
      "  Grand Theft Auto V · PC：作品：attributes.firstReleaseYear、作品：raw.databaseIds、作品：raw.platforms",
      "  Grand Theft Auto V · PS5：版本：raw.releaseYear",
    ]);
    expect(detailLines(plan, 0).filter((line) => line.startsWith(" "))).toEqual([
      "  ……还有 1 个",
      "  ……还有 2 个",
    ]);
  });
});

describe("没下到封面的条目", () => {
  const hour = 3_600_000;
  const image = (file: string) => `https://images.launchbox-app.com/${file}`;
  const triedAt = Date.parse("2026-12-03T14:15:00.000Z");
  const record = (failures: number, cover: string | null = image("na.jpg")): Uncovered => ({
    at: new Date(triedAt).toISOString(),
    failures,
    cover,
  });
  const broken = entry({
    databaseId: "7",
    name: "Broken",
    covers: [{ fileName: "bad.png", region: "World" }],
  });

  it("头一回没下到，下次运行照试；连着两回隔 3 天，再往后隔 7 天", () => {
    const cover = image("na.jpg");
    expect(retryDue(record(1), cover, triedAt + 19 * hour)).toBe(false);
    expect(retryDue(record(1), cover, triedAt + 20 * hour)).toBe(true);
    expect(retryDue(record(2), cover, triedAt + 72 * hour - 1)).toBe(false);
    expect(retryDue(record(2), cover, triedAt + 72 * hour)).toBe(true);
    expect(retryDue(record(3), cover, triedAt + 168 * hour - 1)).toBe(false);
    expect(retryDue(record(9), cover, triedAt + 168 * hour)).toBe(true);
  });

  it("来源换了图就不用等，马上再试", () => {
    expect(retryDue(record(5), image("jp.jpg"), triedAt)).toBe(true);
    expect(retryDue(record(5, null), image("na.jpg"), triedAt)).toBe(true);
  });

  it("还没到日子的条目不导，在目录里的照样导；跳过的记录交回去接着记着", () => {
    const uncovered = new Map([
      // 在目录里：记录再新也照样导，它的资料要更新
      ["20952", record(1)],
      ["7", record(4, image("bad.png"))],
    ]);
    const result = skipUncovered([computer, playstation, broken], new Set(["20952"]), uncovered, triedAt + 12 * hour);

    expect(result.picked.map((game) => game.databaseId)).toEqual(["20952", "218978"]);
    expect([...result.skipped]).toEqual(["7"]);
  });

  it("同步完了记一笔：没下到的回数从一数起，跳过的照旧，别的不再记", () => {
    // 20952 在目录里，试过也没下到，可有藏品指着它，没删：不用再记。9 是数据里已经没有了的
    const uncovered = new Map([
      ["20952", record(3)],
      ["7", record(2, image("bad.png"))],
      ["9", record(1)],
    ]);
    const at = triedAt + 60_000;
    const next = rememberUncovered(uncovered, new Set(["7"]), ["218978:edition"], [computer, playstation], at);

    expect(next.get("218978")).toEqual({ at: new Date(at).toISOString(), failures: 1, cover: image("jp.jpg") });
    expect(next.get("7")).toEqual(record(2, image("bad.png")));
    expect([...next.keys()].sort()).toEqual(["218978", "7"]);
  });

  it("到了日子又没下到：接着那一笔记，回数加一、日子换成现在；数据里没有了的，封面地址记成空的", () => {
    const first = rememberUncovered(new Map(), new Set(), ["20952:edition", "9:edition"], [computer], triedAt);
    const at = triedAt + 8 * 24 * hour;
    const again = rememberUncovered(first, new Set(), ["20952:edition"], [computer], at);

    expect(first.get("9")).toEqual({ at: new Date(triedAt).toISOString(), failures: 1, cover: null });
    expect(again.size).toBe(1);
    expect(again.get("20952")).toEqual({ at: new Date(at).toISOString(), failures: 2, cover: image("na.jpg") });
  });
});
