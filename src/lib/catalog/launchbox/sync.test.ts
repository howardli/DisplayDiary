import { describe, expect, it } from "vitest";
import type { Attributes } from "../../templates/validation.ts";
import type { LaunchBoxEntry } from "./metadata.ts";
import {
  changedKeys,
  detailLines,
  inFullScope,
  planSync,
  resolveWorks,
  summaryLine,
} from "./sync.ts";
import type { CatalogEditionInput } from "../store/editions.ts";
import type { ImportedState, ImportedWork } from "../store/state.ts";
import { groupByTitle, toEditions, workIds } from "./editions.ts";
import {
  archiveFingerprint,
  needDownload,
  readRemoteArchive,
  rememberUncovered,
  retryDue,
  type RemoteArchive,
  type Uncovered,
} from "./sync-state.ts";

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
      workExternalId: edition.workExternalId,
    });
    if (covers && edition.coverUrl) state.coverUrls.set(editionId, edition.coverUrl);
    if (!state.works.has(edition.workExternalId)) {
      state.works.set(edition.workExternalId, {
        id: `work-${edition.workExternalId}`,
        title: edition.work.title,
        attributes: structuredClone(edition.work.attributes),
        popularity: edition.work.popularity,
        raw: structuredClone(edition.work.raw),
      });
    }
  }
  return state;
}

/** 目录里的一个作品，名下一个版本都没有（比如来源改了名字之后新建的那个）。 */
const emptyWork = (workExternalId: string, title: string): ImportedWork => ({
  id: `work-${workExternalId}`,
  title,
  attributes: {},
  popularity: null,
  raw: {},
});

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

  it("封面缺着的补上", () => {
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

  it("在目录里、还没有封面的版本：记录没到再试的日子、来源也没换图的，这次封面先不补，记录接着记着", () => {
    const inputs = editions(computer, playstation);
    const plan = planSync(inputs, stored(inputs, false), {
      skipCover: false,
      uncovered: new Map([["20952", record(2)]]),
      now: triedAt + 12 * hour,
    });

    // 20952 连着两回没下到，要隔 3 天；218978 没有记录，照常去补
    expect(labels(plan.covers)).toEqual(["218978:edition"]);
    expect([...plan.waiting]).toEqual(["20952"]);
    expect(plan.kept).toBe(1);
    expect(summaryLine(plan, 0)).toBe(
      "新导入 0 个版本，资料变了 0 个，封面要补或要换 1 个，1 个没变（其中 1 个上回没下到封面、还没到再试的时候，这次先不补）",
    );
  });

  it("到了日子，或者来源换了图，就照常去补", () => {
    const inputs = editions(computer, playstation);
    const known = stored(inputs, false);
    const due = planSync(inputs, known, {
      skipCover: false,
      uncovered: new Map([["20952", record(2)]]),
      now: triedAt + 72 * hour,
    });
    expect(labels(due.covers)).toEqual(["20952:edition", "218978:edition"]);
    expect(due.waiting.size).toBe(0);

    const replaced = planSync(inputs, known, {
      skipCover: false,
      uncovered: new Map([["20952", record(5, image("old.jpg"))]]),
      now: triedAt + 12 * hour,
    });
    expect(labels(replaced.covers)).toEqual(["20952:edition", "218978:edition"]);
    expect(replaced.waiting.size).toBe(0);
  });

  it("记录只管补不补封面：还没导过的条目有记录也照样新建，资料变了的照样更新", () => {
    const inputs = [...editions({ ...computer, overview: "Changed." }, playstation), ...toEditions([broken], "7")];
    const plan = planSync(inputs, stored(editions(computer, playstation), false), {
      skipCover: false,
      // 20952 连着四回没下到，要隔 7 天；7 也一样
      uncovered: new Map([
        ["20952", record(4)],
        ["7", record(4, image("bad.png"))],
      ]),
      now: triedAt + 12 * hour,
    });

    expect(labels(plan.created)).toEqual(["7:edition"]);
    expect(plan.changed.map(({ fields }) => fields.join("、"))).toEqual(["作品：raw.overview"]);
    // 20952 资料变了要写（写的时候会再去找一回封面），218978 没有记录照常去补
    expect(labels(plan.todo)).toEqual(["20952:edition", "218978:edition", "7:edition"]);
    expect([...plan.waiting]).toEqual([]);
  });

  it("同步完了记一笔：没下到的回数接着往上数、日子换成现在，没到日子的照旧，别的不再记", () => {
    // 20952 到了日子又没下到。7 还没到再试的日子，这回没补。9 是数据里已经没有了的
    const uncovered = new Map([
      ["20952", record(3)],
      ["7", record(2, image("bad.png"))],
      ["9", record(1)],
    ]);
    const at = triedAt + 60_000;
    const next = rememberUncovered(
      uncovered,
      new Set(["7"]),
      editions(computer, playstation),
      at,
    );

    expect(next.get("20952")).toEqual({ at: new Date(at).toISOString(), failures: 4, cover: image("na.jpg") });
    expect(next.get("218978")).toEqual({ at: new Date(at).toISOString(), failures: 1, cover: image("jp.jpg") });
    expect(next.get("7")).toEqual(record(2, image("bad.png")));
    expect([...next.keys()].sort()).toEqual(["20952", "218978", "7"]);
  });

  it("头一回没下到：回数从一数起", () => {
    const first = rememberUncovered(new Map(), new Set(), editions(computer), triedAt);

    expect(first.get("20952")).toEqual({
      at: new Date(triedAt).toISOString(),
      failures: 1,
      cover: image("na.jpg"),
    });
  });
});

describe("每个作品用目录里的哪一个", () => {
  // 同一个游戏的三个版本：N64、PS1 上的原版，Windows 上的重制版。来源后来把重制版拆出去单成了一个游戏
  const n64 = entry({
    databaseId: "397",
    name: "Resident Evil 2",
    platform: "Nintendo 64",
    ratingCount: 184,
    covers: [{ fileName: "n64.jpg", region: "North America" }],
  });
  const ps1 = entry({
    databaseId: "2937",
    name: "Resident Evil 2",
    platform: "Sony Playstation",
    ratingCount: 90,
    covers: [{ fileName: "ps1.jpg", region: "North America" }],
  });
  const remake = entry({
    databaseId: "417870",
    name: "Resident Evil 2 (2019)",
    platform: "Windows",
    ratingCount: 139,
    covers: [{ fileName: "pc.jpg", region: "North America" }],
  });
  const resolve = (all: LaunchBoxEntry[], known: ImportedState, picked = all) =>
    resolveWorks(groupByTitle(picked), known, workIds(all));
  /**
   * 拆出去之前导的：三个版本都在“Resident Evil 2”（编号 397）名下。
   * 之后同步给新名字建了作品（编号 417870，带着封面），版本却没挪过来，它一直空着。
   */
  const splitState = (): ImportedState => {
    const known = stored(toEditions([{ ...remake, name: "Resident Evil 2" }, n64, ps1], "397"));
    const newer = stored(toEditions([remake], "417870"));
    for (const [key, work] of newer.works) known.works.set(key, work);
    for (const [key, url] of newer.coverUrls) known.coverUrls.set(key, url);
    return known;
  };

  it("目录里有这个编号的作品就用它，哪怕它一个版本都没有：版本还留在旧名字的作品下，也归到新名字这里", () => {
    const resolved = resolve([n64, ps1, remake], splitState());
    expect(resolved.get("resident evil 2")).toBe("397");
    expect(resolved.get("resident evil 2 2019")).toBe("417870");
  });

  it("整个标题改了名：沿用实际握着这一组版本的那个作品，哪怕它的编号不是这个标题的", () => {
    const id7 = entry({ databaseId: "7", name: "New Name", platform: "Windows" });
    const id9 = entry({ databaseId: "9", name: "New Name", platform: "Nintendo Switch" });
    // 以前叫 Old Name，连同编号更小的 3 一起导的，作品的编号是 3。3 后来从数据里没有了
    const known = stored(toEditions([id7, id9], "3"));
    known.works.get("3")!.title = "Old Name";

    expect(resolve([id7, id9], known).get("new name")).toBe("3");
  });

  it("别的组按编号认领的作品不能抢：抢过来两组就并成一个了", () => {
    const id3 = entry({ databaseId: "3", name: "Old Name", platform: "Windows" });
    const id7 = entry({ databaseId: "7", name: "New Name", platform: "Nintendo Switch" });
    // 7 以前也叫 Old Name，版本在作品 3 名下；现在改了名字，自己成了一组
    const known = stored(toEditions([{ ...id7, name: "Old Name" }, id3], "3"));

    const resolved = resolve([id3, id7], known);
    expect(resolved.get("old name")).toBe("3");
    // 没有编号 7 的作品，握着它的作品 3 又是 Old Name 那一组的：新建一个
    expect(resolved.get("new name")).toBe("7");
  });

  it("握着的一样多时编号小的那个沿用；谁都没握过就用这个标题的编号新建", () => {
    const id4 = entry({ databaseId: "4", name: "Merged", platform: "Windows" });
    const id6 = entry({ databaseId: "6", name: "Merged", platform: "Nintendo Switch" });
    const fresh = entry({ databaseId: "8", name: "Fresh", platform: "Windows" });
    // 以前是两个游戏，各连着一个编号更小的条目（3、5，后来没有了）导的
    const known = stored(toEditions([id4], "3"));
    for (const [key, value] of stored(toEditions([id6], "5")).editions) {
      known.editions.set(key, value);
    }
    known.works.set("5", emptyWork("5", "Other Old Name"));

    const resolved = resolve([id4, id6, fresh], known);
    expect(resolved.get("merged")).toBe("3");
    expect(resolved.get("fresh")).toBe("8");
  });

  it("评分数换了名次、可是写得最多的拼法没变：作品的标题不变，不报改动；写得最多的换了才报“作品：标题”", () => {
    const second = entry({ databaseId: "1", name: "Mega Man II", ratingCount: 10, releaseDate: "2012-01-01" });
    const two = entry({ databaseId: "2", name: "Mega Man 2", ratingCount: 30, releaseDate: "2012-01-02" });
    const three = entry({ databaseId: "3", name: "Mega Man 2", ratingCount: 20, releaseDate: "2012-01-03" });
    // 目录里的作品：三个条目里两个写 Mega Man 2，标题就是它
    const known = stored(toEditions([two, three, second], "1"));
    expect(known.works.get("1")?.title).toBe("Mega Man 2");

    // 写成 Mega Man II 的那个条目评分数涨到了最多：排头的条目换了，作品资料里那份排头那个条目的副本跟着换，可标题不变
    const same = planSync(toEditions([{ ...second, ratingCount: 99 }, two, three], "1"), known, { skipCover: true });
    expect(same.changed.flatMap(({ fields }) => fields)).not.toContain("作品：标题");
    // 又来了一个写 Mega Man II 的条目，两种拼法一样多了：用评分数最多的那个条目的
    const fourth = entry({ databaseId: "4", name: "Mega Man II", ratingCount: 1 });
    const renamed = planSync(toEditions([{ ...second, ratingCount: 99 }, two, three, fourth], "1"), known, {
      skipCover: true,
    });
    expect(renamed.changed[0]?.fields).toContain("作品：标题");
  });

  it("版本挂在别的作品下：比对报“版本：作品”，交给 importEdition 挪过去；作品自己的资料也在排头的版本上写", () => {
    const plan = planSync(
      [...toEditions([n64, ps1], "397"), ...toEditions([remake], "417870")],
      splitState(),
      { skipCover: false },
    );

    // 要写的只有两个：原版的排头版本（作品名下少了重制版那一条，作品资料跟着改）和挪过去的那一个。
    // 新名字那个作品的资料和封面都是对的，差的只是版本没挪过来
    expect(labels(plan.todo)).toEqual(["397:edition", "417870:edition"]);
    expect(plan.changed[0]?.fields.join("、")).toBe("作品：raw.databaseIds、作品：raw.platforms");
    // 条目自己的名字也变了（版本资料里记着），一并写
    expect(plan.changed[1]?.fields).toEqual(["版本：作品", "版本：raw.name"]);
    expect(plan.covers).toEqual([]);
    // PS1 上的原版什么都没变：不动
    expect(plan.kept).toBe(1);
  });
});
