import { describe, expect, it } from "vitest";
import {
  coverUrl,
  fetchIgdbToken,
  igdbQuery,
  pickChineseName,
  platformValue,
  popularGamesQuery,
  searchGamesQuery,
  toCatalogWork,
  type IgdbGame,
  type IgdbPlatform,
} from "./igdb.ts";

const eldenRing: IgdbGame = {
  id: 1245620,
  name: "Elden Ring",
  slug: "elden-ring",
  first_release_date: 1645660800,
  summary: "The Golden Order has been broken.",
  total_rating: 94.5,
  total_rating_count: 5123,
  involved_companies: [
    { developer: true, publisher: true, company: { name: "FromSoftware" } },
    { publisher: true, company: { name: "Bandai Namco Entertainment" } },
    // 只负责移植的，既不是开发商也不是发行商
    { developer: false, publisher: false, company: { name: "Some Porter" } },
    { developer: true, company: null },
  ],
  cover: { image_id: "co1r7f" },
  platforms: [6, 169, 167],
};

const platforms = new Map<number, IgdbPlatform>([
  [6, { id: 6, name: "PC (Microsoft Windows)", abbreviation: "PC (Microsoft Windows)" }],
  [169, { id: 169, name: "Xbox Series X|S", abbreviation: "Xbox Series X|S" }],
  [167, { id: 167, name: "PlayStation 5", abbreviation: "PS5" }],
]);

describe("映射成游戏类别的作品", () => {
  it("资料进作品层，评分数当热度，封面拼出地址", () => {
    const work = toCatalogWork(eldenRing, { platforms });

    expect(work).toMatchObject({
      category: "game",
      title: "Elden Ring",
      attributes: {
        developer: "FromSoftware",
        publisher: "FromSoftware、Bandai Namco Entertainment",
        firstReleaseYear: 2022,
      },
      popularity: 5123,
      source: "igdb",
      externalId: "1245620",
      coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1r7f.jpg",
    });
    // 表单字段放不下的留在原始资料里
    expect(work.raw).toMatchObject({
      name: "Elden Ring",
      chineseName: null,
      platforms: [
        { igdbId: 6, name: "PC (Microsoft Windows)", value: "pc" },
        { igdbId: 169, name: "Xbox Series X|S", value: "xbox-series" },
        { igdbId: 167, name: "PlayStation 5", value: "ps5" },
      ],
    });
  });

  it("有中文名时用中文名做标题，原名留在原始资料里", () => {
    const work = toCatalogWork(eldenRing, { chineseName: "艾尔登法环" });

    expect(work.title).toBe("艾尔登法环");
    expect(work.raw.name).toBe("Elden Ring");
    expect(work.raw.chineseName).toBe("艾尔登法环");
  });

  it("系列优先取 collection，没有再用 franchise", () => {
    const fromCollection = toCatalogWork({ ...eldenRing, collection: { id: 1, name: "Elden Ring" }, franchise: { id: 2, name: "Souls" } });
    const fromFranchise = toCatalogWork({ ...eldenRing, franchise: { id: 2, name: "Souls" } });

    expect(fromCollection.attributes.series).toBe("Elden Ring");
    expect(fromFranchise.attributes.series).toBe("Souls");
  });

  it("缺的资料不会编一个出来", () => {
    const bare = toCatalogWork({ id: 7, name: "某游戏", first_release_date: 9999999999999 });

    expect(bare).toMatchObject({
      title: "某游戏",
      attributes: {},
      popularity: null,
      coverUrl: null,
    });
  });
});

describe("平台对照", () => {
  const platform = (name: string, abbreviation?: string): IgdbPlatform => ({ id: 1, name, abbreviation });

  it("常见的平台都能对上", () => {
    expect(platformValue(platform("PlayStation 5", "PS5"))).toBe("ps5");
    expect(platformValue(platform("Nintendo Switch", "Switch"))).toBe("switch");
    expect(platformValue(platform("Nintendo Switch 2", "Switch 2"))).toBe("switch2");
    expect(platformValue(platform("Xbox Series X|S", "Xbox Series X|S"))).toBe("xbox-series");
    expect(platformValue(platform("Nintendo Entertainment System", "NES"))).toBe("fc");
    expect(platformValue(platform("Mac", "Mac"))).toBe("pc");
  });

  it("对不上的返回 null", () => {
    expect(platformValue(platform("Oculus Quest", "Quest"))).toBeNull();
  });
});

describe("中文名", () => {
  const game: IgdbGame = { id: 10, name: "Hades" };

  it("优先用标了中国区的", () => {
    const names = pickChineseName(
      [
        { game: 10, name: "Hades", region: 2 },
        { game: 10, name: "黑帝斯", region: 6 },
        { game: 10, name: "哈迪斯", region: 7 },
      ],
      game,
    );
    expect(names).toBe("黑帝斯");
  });

  it("没标中国区时，找带汉字但不是日文假名的", () => {
    expect(pickChineseName([{ game: 10, name: "ハデス", region: 5 }, { game: 10, name: "哈迪斯" }], game)).toBe("哈迪斯");
    expect(pickChineseName([{ game: 10, name: "ハデス", region: 5 }, { game: 10, name: "Hades" }], game)).toBeNull();
  });

  it("只认这个游戏自己的", () => {
    expect(pickChineseName([{ game: 11, name: "别的游戏", region: 6 }], game)).toBeNull();
  });
});

describe("查询语句", () => {
  it("热门查询只要正篇，按评分数排", () => {
    const query = popularGamesQuery(500, 1000);

    expect(query).toContain("fields name,slug,first_release_date");
    expect(query).toContain("cover.image_id");
    expect(query).toContain("where category = 0 & version_parent = null & parent_game = null");
    expect(query).toContain("sort total_rating_count desc; limit 500; offset 1000;");
  });

  it("搜索词里的引号和分号被去掉", () => {
    const query = searchGamesQuery('黑"神\\话;limit 999');

    expect(query).toContain('search "黑 神 话 limit 999";');
    expect(query).toContain("where category = 0");
  });

  it("没有封面就没有地址", () => {
    expect(coverUrl(undefined)).toBeNull();
  });
});

describe("请求", () => {
  const okJson = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

  it("换令牌时带上 Client ID 和 Secret", async () => {
    let sent: RequestInit | undefined;
    let url = "";
    const token = await fetchIgdbToken("id-123", "secret-456", async (input, init) => {
      url = String(input);
      sent = init;
      return okJson({ access_token: "tok", expires_in: 5587808 });
    });

    expect(token).toBe("tok");
    expect(url).toBe("https://id.twitch.tv/oauth2/token");
    expect(String(sent?.body)).toBe("client_id=id-123&client_secret=secret-456&grant_type=client_credentials");
  });

  it("查询时把 Client ID 和令牌放在请求头里，语句放在请求体里", async () => {
    let sent: RequestInit | undefined;
    let url = "";
    const rows = await igdbQuery(
      { clientId: "id-123", accessToken: "tok" },
      "games",
      "fields name; limit 1;",
      async (input, init) => {
        url = String(input);
        sent = init;
        return okJson([{ id: 1, name: "x" }]);
      },
    );

    expect(rows).toEqual([{ id: 1, name: "x" }]);
    expect(url).toBe("https://api.igdb.com/v4/games");
    expect(sent?.method).toBe("POST");
    expect((sent?.headers as Record<string, string>)["Client-ID"]).toBe("id-123");
    expect((sent?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(sent?.body).toBe("fields name; limit 1;");
  });

  it("太频繁和出错时给出看得懂的提示", async () => {
    const auth = { clientId: "id-123", accessToken: "tok" };
    await expect(
      igdbQuery(auth, "games", "fields name;", async () => new Response("too many", { status: 429 })),
    ).rejects.toThrow("太频繁");
    await expect(
      igdbQuery(auth, "games", "fields name;", async () => new Response("bad query", { status: 400 })),
    ).rejects.toThrow("IGDB 查询 games 失败（400）bad query");
    await expect(
      fetchIgdbToken("id-123", "wrong", async () => new Response("no", { status: 401 })),
    ).rejects.toThrow("访问令牌失败（401）");
  });
});
