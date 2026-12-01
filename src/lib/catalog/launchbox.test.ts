import { describe, expect, it } from "vitest";
import { FORMAT_KEY } from "../templates/registry.ts";
import { aliasesBy, parseAliases } from "./aliases.ts";
import {
  IMAGE_URL,
  groupByTitle,
  parseMetadata,
  parsePlatforms,
  titleKey,
  toEditions,
  workIds,
  type LaunchBoxCover,
  type LaunchBoxEntry,
} from "./launchbox.ts";

// 从真实的 Metadata.xml 上裁下来的片段，只留了解析要用的部分。

/** 把一段文字按行交出去，和逐行读文件一样。 */
async function* lines(text: string) {
  for (const line of text.split("\n")) yield line;
}

const parse = (games: string, images = "") =>
  parseMetadata(
    lines(
      `<?xml version="1.0" standalone="yes"?>\n<LaunchBox>\n${games}${images}</LaunchBox>\n`,
    ),
  );

const SNIPPET = `  <Game>
    <Name>Pokémon Rouge</Name>
    <ReleaseDate>1996-02-27T00:00:00+09:00</ReleaseDate>
    <Overview>First line
second line &amp; more
&lt;end&gt;</Overview>
    <ReleaseType>Released</ReleaseType>
    <Cooperative>false</Cooperative>
    <DatabaseID>161</DatabaseID>
    <CommunityRating>4.775</CommunityRating>
    <Platform>Nintendo Game &amp; Watch</Platform>
    <CommunityRatingCount>1872</CommunityRatingCount>
    <Genres />
    <Developer>Nintendo</Developer>
    <Publisher>Nintendo</Publisher>
  </Game>
  <Game>
    <Name>3D Atlas</Name>
    <ReleaseYear>1994</ReleaseYear>
    <MaxPlayers>1</MaxPlayers>
    <ReleaseType>Homebrew</ReleaseType>
    <DatabaseID>219683</DatabaseID>
    <CommunityRatingCount>0</CommunityRatingCount>
    <Platform>3DO Interactive Multiplayer</Platform>
    <SomethingNew>以后新加的字段</SomethingNew>
  </Game>
  <Game>
    <Name>没有编号的条目</Name>
    <Platform>Windows</Platform>
  </Game>
`;

const IMAGES = `  <GameImage>
    <DatabaseID>161</DatabaseID>
    <FileName>06da83f4.jpg</FileName>
    <Type>Screenshot - Gameplay</Type>
  </GameImage>
  <GameImage>
    <DatabaseID>161</DatabaseID>
    <FileName>5b1327a6.jpg</FileName>
    <Type>Box - Front</Type>
    <Region>Japan</Region>
    <CRC32>1</CRC32>
  </GameImage>
  <GameImage>
    <DatabaseID>219683</DatabaseID>
    <FileName>ced8d5ca.jpg</FileName>
    <Type>Box - Front</Type>
  </GameImage>
`;

describe("解析 Metadata.xml", () => {
  it("一个 Game 是一个条目，没填的是 null，只读用得上的字段", async () => {
    const entries = await parse(SNIPPET, IMAGES);

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      databaseId: "161",
      name: "Pokémon Rouge",
      platform: "Nintendo Game & Watch",
      releaseType: "Released",
      // 带着时刻的只留日期
      releaseDate: "1996-02-27",
      releaseYear: null,
      developer: "Nintendo",
      publisher: "Nintendo",
      genres: null,
      cooperative: false,
      rating: 4.775,
      ratingCount: 1872,
      maxPlayers: null,
    });
    expect(entries[1]).toMatchObject({
      databaseId: "219683",
      releaseDate: null,
      releaseYear: 1994,
      maxPlayers: 1,
      rating: null,
      ratingCount: 0,
      cooperative: null,
    });
  });

  it("跨行的简介读到闭合标签为止，里面的转义换回原来的字符", async () => {
    const [entry] = await parse(SNIPPET, IMAGES);

    expect(entry.overview).toBe("First line\nsecond line & more\n<end>");
  });

  it("只收 Box - Front 的封面，挂在各自的条目上；没标地区的就是 null", async () => {
    const entries = await parse(SNIPPET, IMAGES);

    expect(entries[0].covers).toEqual([{ fileName: "5b1327a6.jpg", region: "Japan" }]);
    expect(entries[1].covers).toEqual([{ fileName: "ced8d5ca.jpg", region: null }]);
  });
});

describe("解析 Platforms.xml", () => {
  it("每个平台的类别；名字里的 &amp; 换回 &，别的字段不读", async () => {
    const platforms = await parsePlatforms(
      lines(`<?xml version="1.0" standalone="yes"?>
<LaunchBox>
  <Platform>
    <Name>3DO Interactive Multiplayer</Name>
    <Notes>第一行
第二行</Notes>
    <Category>Consoles</Category>
    <UseMameFiles>false</UseMameFiles>
  </Platform>
  <Platform>
    <Name>Nintendo Game &amp; Watch</Name>
    <Emulated>false</Emulated>
    <PlatformAlternateName>
      <Alternate>Game &amp; Watch</Alternate>
    </PlatformAlternateName>
    <Category>Handhelds</Category>
  </Platform>
</LaunchBox>`),
    );

    expect([...platforms]).toEqual([
      ["3DO Interactive Multiplayer", "Consoles"],
      ["Nintendo Game & Watch", "Handhelds"],
    ]);
  });
});

describe("归成作品", () => {
  it("标题不分大小写、标点、空格和重音符号", () => {
    expect(titleKey("Pokémon Rouge")).toBe(titleKey("pokemon rouge"));
    expect(titleKey("Half-Life 2")).toBe(titleKey("Half Life 2"));
    expect(titleKey("Super Mario Bros. 3")).not.toBe(titleKey("Super Mario Bros. 2"));
  });

  it("两个字母以上的罗马数字和阿拉伯数字算同一个，单个字母的不算", () => {
    expect(titleKey("Final Fantasy VII")).toBe(titleKey("Final Fantasy 7"));
    expect(titleKey("The Witcher III: Wild Hunt")).toBe(titleKey("The Witcher 3: Wild Hunt"));
    expect(titleKey("Mega Man X")).not.toBe(titleKey("Mega Man 10"));
    // 日文假名上的浊点不动
    expect(titleKey("ゼルダの伝説")).not.toBe(titleKey("せルタの伝説"));
  });

  it("作品的编号取这个标题里最小的那个，和这次选没选它无关", () => {
    const games = [
      { databaseId: "900", name: "Doom" },
      { databaseId: "12", name: "DOOM" },
      { databaseId: "35284", name: "Doom" },
      { databaseId: "7", name: "Something Else" },
    ] as LaunchBoxEntry[];

    const ids = workIds(games);

    expect(ids.get(titleKey("Doom"))).toBe("12");
    expect(ids.get(titleKey("Something Else"))).toBe("7");
  });

  it("同名的条目归到一组，评分数多的排在前面；组也按评分数从多到少排", () => {
    const games = [
      { databaseId: "1", name: "Zelda", ratingCount: 5 },
      { databaseId: "2", name: "Aladdin", ratingCount: 50 },
      { databaseId: "3", name: "zelda", ratingCount: 40 },
      { databaseId: "4", name: "Aladdin", ratingCount: 50 },
      { databaseId: "5", name: "Zelda", ratingCount: 40 },
    ] as LaunchBoxEntry[];

    const groups = groupByTitle(games);

    expect(groups.map((group) => group.map((game) => game.databaseId))).toEqual([
      ["2", "4"],
      ["3", "5", "1"],
    ]);
  });
});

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

describe("整理成版本", () => {
  const gta = [
    entry({
      databaseId: "20952",
      name: "Grand Theft Auto V",
      platform: "Windows",
      ratingCount: 829,
      rating: 4.3,
      releaseDate: "2015-04-14",
      developer: "Rockstar North",
      publisher: "Rockstar Games",
      steamAppId: "271590",
      covers: [
        { fileName: "eu.jpg", region: "Europe" },
        { fileName: "na.jpg", region: "North America" },
        { fileName: "us.jpg", region: "United States" },
      ],
    }),
    entry({
      databaseId: "218978",
      name: "Grand Theft Auto V",
      platform: "Sony Playstation 5",
      ratingCount: 15,
      releaseYear: 2022,
    }),
  ];

  it("一个平台是一个版本，封面只用一张：挑离自己近的地区的", () => {
    const editions = toEditions(gta, "13353");

    expect(editions.map((edition) => edition.externalId)).toEqual([
      "20952:edition",
      "218978:edition",
    ]);
    // 欧洲排在北美后面，所以用的是北美那张
    expect(editions.map((edition) => edition.coverUrl)).toEqual([`${IMAGE_URL}/na.jpg`, null]);
  });

  it("版本带着平台、发行日期和形态，Steam 的编号放进商店标识；不分地区", () => {
    const [computer, playstation] = toEditions(gta, "13353");

    expect(computer.attributes).toEqual({
      [FORMAT_KEY]: "physical",
      platform: ["pc"],
      releaseDate: "2015-04-14",
      storeId: "271590",
    });
    // 一张封面都没有的条目也给一个版本，只是没有封面，这个平台照样能选
    expect(playstation.attributes).toEqual({ [FORMAT_KEY]: "physical", platform: ["ps5"] });
  });

  it("作品的开发商、发行商取评分数最多的那个条目，每个版本都带着同一个作品", () => {
    const editions = toEditions(gta, "13353");

    expect(editions[0].work).toMatchObject({
      templateId: "game",
      title: "Grand Theft Auto V",
      popularity: 829,
      attributes: {
        developer: "Rockstar North",
        publisher: "Rockstar Games",
        // 两个版本里 PC 这版最早（另一版是 2022 年的 PS5 版），所以也是首发年份
        firstReleaseYear: 2015,
      },
    });
    expect(editions[1].work).toBe(editions[0].work);
    expect(editions[1].workExternalId).toBe("13353");
    expect(editions[0].work.raw).toMatchObject({
      databaseIds: ["20952", "218978"],
      platforms: ["Windows", "Sony Playstation 5"],
    });
    expect(editions[0].raw).toMatchObject({
      region: "North America",
      rating: 4.3,
      ratingCount: 829,
      steamAppId: "271590",
    });
  });

  it("首发年份是各版本里最早的那一年，不是评分数最多的那版的；版本各记自己的发行日期", () => {
    const editions = toEditions(
      [
        ...gta,
        entry({
          databaseId: "7917",
          name: "Grand Theft Auto V",
          platform: "Sony Playstation 3",
          ratingCount: 60,
          releaseDate: "2013-09-17",
        }),
      ],
      "13353",
    );

    // 评分数最多的还是 PC 版，开发商也取它的；但游戏是 2013 年先在 PS3 上出的
    expect(editions[0].work.popularity).toBe(829);
    expect(editions[0].work.attributes).toMatchObject({
      developer: "Rockstar North",
      firstReleaseYear: 2013,
    });
    expect(editions.map((edition) => edition.attributes.releaseDate)).toEqual([
      "2015-04-14",
      undefined,
      "2013-09-17",
    ]);
  });

  it("只知道年份的版本也算；排头的条目没有日期时用别的版本的，都没有日期就没有首发年份", () => {
    const mostRated = entry({ ratingCount: 9 });
    const [withYear, without] = [
      toEditions(
        [mostRated, entry({ databaseId: "2", releaseYear: 2001 }), entry({ databaseId: "3" })],
        "1",
      ),
      toEditions([mostRated, entry({ databaseId: "2" })], "1"),
    ];

    expect(withYear[0].work.attributes).toEqual({ firstReleaseYear: 2001 });
    expect(without[0].work.attributes).toEqual({});
  });

  it("别名按标题对到作品上，照清单里的先后带着，每个版本带着同一个作品；清单里没有它的作品别名是空的", () => {
    const aliases = aliasesBy(
      parseAliases("grand theft auto v = 侠盗猎车手5, GTA5\nHades = 哈迪斯"),
      titleKey,
    );
    const editions = toEditions(gta, "13353", aliases.get(titleKey(gta[0].name)));
    const bare = toEditions([entry({ databaseId: "9", name: "Portal" })], "9");

    // 清单里的名字只是大小写和库里的不一样，照样对得上
    expect(editions[0].work.aliases).toEqual(["侠盗猎车手5", "GTA5"]);
    expect(editions[1].work).toBe(editions[0].work);
    expect(bare[0].work.aliases).toEqual([]);
  });

  it("只有排在最前面的那个版本带着作品的封面", () => {
    const editions = toEditions(gta, "13353");

    expect(editions.map((edition) => edition.workCoverUrl)).toEqual([`${IMAGE_URL}/na.jpg`, null]);
  });

  it("评分数最多的条目一张封面都没有时，作品的封面用别的条目的", () => {
    const editions = toEditions(
      [
        entry({ databaseId: "10", ratingCount: 100 }),
        entry({
          databaseId: "11",
          platform: "Nintendo Switch",
          ratingCount: 20,
          covers: [{ fileName: "switch-jp.jpg", region: "Japan" }],
        }),
      ],
      "10",
    );

    expect(editions[0]).toMatchObject({ coverUrl: null, workCoverUrl: `${IMAGE_URL}/switch-jp.jpg` });
    expect(editions[1]).toMatchObject({ coverUrl: `${IMAGE_URL}/switch-jp.jpg`, workCoverUrl: null });
  });

  it("表里没有的平台就用 LaunchBox 的名字；封面挑离自己近的地区的", () => {
    const [edition] = toEditions(
      [
        entry({
          platform: "Sega Genesis",
          covers: [
            { fileName: "later.jpg", region: null },
            { fileName: "middle.jpg", region: "Middle East" },
            { fileName: "de.jpg", region: "Germany" },
            { fileName: "jp.jpg", region: "Japan" },
          ],
        }),
      ],
      "1",
    );

    expect(edition.externalId).toBe("1:edition");
    expect(edition.attributes.platform).toEqual(["Sega Genesis"]);
    // 日本排在德国前面，表里没有的中东更后，没标地区的最后
    expect(edition.coverUrl).toBe(`${IMAGE_URL}/jp.jpg`);
    // 版本不分地区；用的是哪个地区的封面记在原始资料里
    expect(edition.attributes.region).toBeUndefined();
    expect(edition.raw.region).toBe("Japan");
  });

  it("排在前面但没有图的那张不算，用下一张", () => {
    const [edition] = toEditions(
      [
        entry({
          covers: [
            { fileName: null, region: "Japan" },
            { fileName: "na.jpg", region: "North America" },
          ],
        }),
      ],
      "1",
    );

    expect(edition.coverUrl).toBe(`${IMAGE_URL}/na.jpg`);
  });

  it("只有没标地区的封面时，就用没标地区的那张", () => {
    const [edition] = toEditions(
      [entry({ covers: [{ fileName: "a.jpg", region: null }, { fileName: "b.jpg", region: null }] })],
      "1",
    );

    expect(edition.externalId).toBe("1:edition");
    expect(edition.coverUrl).toBe(`${IMAGE_URL}/a.jpg`);
  });

  it("同一个地区有好几张时取地址排在最前面的那张，和它们在文件里的先后无关", () => {
    const covers = [
      { fileName: "c.jpg", region: "North America" },
      { fileName: "a.jpg", region: "North America" },
      { fileName: "d.jpg", region: "Japan" },
      { fileName: "b.jpg", region: "Japan" },
    ];
    const pick = (list: LaunchBoxCover[]) => toEditions([entry({ covers: list })], "1")[0].coverUrl;

    // LaunchBox 每天导出的整包里，同一个条目的封面先后会变。选中的不能跟着变，不然同步天天都有“换了图”的要重下
    expect(pick(covers)).toBe(`${IMAGE_URL}/b.jpg`);
    expect(pick([...covers].reverse())).toBe(`${IMAGE_URL}/b.jpg`);
    // 直接给地址的也一样按地址排
    expect(
      pick([
        { fileName: null, region: "Japan", url: "http://127.0.0.1:1/b.png" },
        { fileName: null, region: "Japan", url: "http://127.0.0.1:1/a.png" },
      ]),
    ).toBe("http://127.0.0.1:1/a.png");
  });

  it("从 JSON 来的封面可以直接给地址", () => {
    const [edition] = toEditions(
      [entry({ covers: [{ fileName: null, region: "Japan", url: "http://127.0.0.1:1/cover.png" }] })],
      "1",
    );

    expect(edition.coverUrl).toBe("http://127.0.0.1:1/cover.png");
  });
});
