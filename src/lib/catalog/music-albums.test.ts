import { describe, expect, it } from "vitest";
import {
  albumType,
  albumWorkOf,
  editionNameOf,
  joinsAlbum,
  releaseInfo,
  sameAlbum,
  withEditionName,
  type ReleaseInfo,
} from "./music-albums.ts";
import { planAlbums, type AlbumEdition, type AlbumWorkState } from "./music-album-plan.ts";

const release = (subjectId: string, overrides: Partial<ReleaseInfo> = {}): ReleaseInfo => ({
  subjectId,
  title: "范特西",
  originalTitle: null,
  artist: "周杰伦",
  descriptors: ["专辑", "CD"],
  genre: null,
  releaseYear: null,
  albumId: null,
  votes: 100_000,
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

describe("两个条目是不是同一张专辑", () => {
  it("都有豆瓣的专辑编号时只认编号", () => {
    // 标题、表演者写得完全不一样，编号一样也是同一张（简繁体、外文名）
    expect(
      sameAlbum(
        release("1", { title: "飞行器的执行周期", albumId: "131467" }),
        release("2", { title: "飛行器的執行週期", albumId: "131467" }),
      ),
    ).toBe(true);
    // 标题、表演者、类型都一样，编号不一样就是两张（王菲的两张《王菲》）
    expect(sameAlbum(release("1", { albumId: "105359" }), release("2", { albumId: "105361" }))).toBe(false);
  });

  it("没有编号的按标题和表演者：只差标点、空白的算同一张", () => {
    expect(sameAlbum(release("1", { title: "Hopes And Fears" }), release("2", { title: "Hopes and  fears" }))).toBe(true);
    expect(sameAlbum(release("1"), release("2", { title: "依然范特西" }))).toBe(false);
    expect(sameAlbum(release("1"), release("2", { artist: "蔡依林" }))).toBe(false);
    // 只有一边有编号，另一边还没读到：也按规矩
    expect(sameAlbum(release("1", { albumId: "9" }), release("2"))).toBe(true);
  });

  it("专辑类型都写了的要一样", () => {
    expect(sameAlbum(release("1", { descriptors: ["单曲", "CD"] }), release("2", { descriptors: ["单曲", "黑胶"] }))).toBe(true);
    expect(sameAlbum(release("1", { descriptors: ["专辑", "CD"] }), release("2", { descriptors: ["单曲", "数字"] }))).toBe(false);
    // 有一边看不出的不拦：条目页上没写专辑类型的、从文件导入时没带说明的
    expect(sameAlbum(release("1", { descriptors: ["专辑", "CD"] }), release("2", { descriptors: [] }))).toBe(true);
  });

  it("表演者的写法可以不一样：只有英文名的和英文名中文名都写的、后面多带了乐团名或者合作者的，都是同一个人", () => {
    expect(
      sameAlbum(
        release("1", { title: "Fearless", artist: "Taylor Swift" }),
        release("2", { title: "Fearless", artist: "Taylor Swift 泰勒·斯威夫特" }),
      ),
    ).toBe(true);
    expect(sameAlbum(release("1", { title: "迷雾森林", artist: "班得瑞" }), release("2", { title: "迷雾森林", artist: "班得瑞乐团" }))).toBe(true);
    expect(
      sameAlbum(
        release("1", { title: "县城记", artist: "五条人 / 朱芳琼 / 梁帆 / 海丰猪威小组" }),
        release("2", { title: "县城记", artist: "五条人" }),
      ),
    ).toBe(true);
    // 简繁体还是两个人，换了个人更是另一张
    expect(sameAlbum(release("1", { artist: "周杰伦" }), release("2", { artist: "周杰倫" }))).toBe(false);
    expect(sameAlbum(release("1", { artist: "Taylor Swift" }), release("2", { artist: "Miley Cyrus" }))).toBe(false);
  });

  it("没有表演者的不并：合辑、原声带常常没有表演者，没法确认是同一张", () => {
    expect(sameAlbum(release("1", { artist: null }), release("2", { artist: null }))).toBe(false);
    // 编号一样还是同一张
    expect(sameAlbum(release("1", { artist: null, albumId: "5" }), release("2", { artist: null, albumId: "5" }))).toBe(true);
  });
});

describe("一个条目归不归得到一个作品下", () => {
  const work = [release("1", { albumId: "7", votes: 500 }), release("3", { albumId: "7", votes: 100 })];

  it("带着同一个专辑编号的归；编号不一样的是另一张专辑，标题、表演者一样也不归", () => {
    expect(joinsAlbum(release("2", { albumId: "7" }), work)).toBe(true);
    expect(joinsAlbum(release("2", { albumId: "8" }), work)).toBe(false);
  });

  it("作品名下的版本都没有编号时按规矩", () => {
    const unknown = [release("1"), release("3", { votes: 100 })];
    expect(joinsAlbum(release("2", { albumId: "7" }), unknown)).toBe(true);
    expect(joinsAlbum(release("2", { albumId: "7", artist: "别人" }), unknown)).toBe(false);
  });
});

describe("一张专辑的作品资料按它的版本算", () => {
  it("标题和艺术家跟着评价人数最多的那个版本，热度取最大的，编号是版本里有的那一个", () => {
    const work = albumWorkOf([
      release("1", { title: "范特西", artist: "周杰伦", votes: 100_000 }),
      release("2", { title: "范特西 (再版)", artist: "周杰倫", albumId: "103820", votes: 120_000 }),
      release("3", { title: "范特西", artist: "周杰伦", votes: null }),
    ]);
    expect(work).toEqual({
      title: "范特西 (再版)",
      attributes: { artist: "周杰倫", albumType: "album" },
      popularity: 120_000,
      albumId: "103820",
      chineseName: null,
      aliases: [],
    });
  });

  it("专辑类型、流派跟着评价人数最多的那个版本，它没写的用别的版本里的；首发年份取几个版本里最早的", () => {
    const work = albumWorkOf([
      release("1", { votes: 9000, descriptors: ["EP", "CD"], genre: null, releaseYear: 2005 }),
      release("2", { votes: 3000, descriptors: ["专辑", "黑胶"], genre: "摇滚", releaseYear: 2001 }),
      release("3", { votes: 100, descriptors: ["单曲"], genre: "流行", releaseYear: 2011 }),
    ]);
    expect(work.attributes).toEqual({ artist: "周杰伦", albumType: "ep", firstReleaseYear: 2001, genre: "摇滚" });
    // 都没写的就没有这几栏
    expect(albumWorkOf([release("1", { descriptors: [] })]).attributes).toEqual({ artist: "周杰伦" });
    // 日期只写到年的也算得出年份；认不出的当作没有
    expect(releaseInfo("1", { title: "叶惠美", releaseDate: "2003" }).releaseYear).toBe(2003);
    expect(releaseInfo("1", { title: "叶惠美", releaseDate: "大概零三年" }).releaseYear).toBeNull();
  });

  it("别名从版本的标题里来：原始的名字（排头那个版本的标题）不动，别的语言写的标题当别名，不挑中文名", () => {
    const english = release("1", {
      title: "La La Land (Original Motion Picture Soundtrack)",
      artist: "Justin Hurwitz",
      votes: 9000,
    });
    const chinese = release("2", { title: "爱乐之城：电影原声带", artist: "Justin Hurwitz", votes: 3000 });
    // 标题是评价人数多的那个版本的，外文名。中文的叫法是别名，中文名是空的
    expect(albumWorkOf([english, chinese])).toMatchObject({
      title: english.title,
      chineseName: null,
      aliases: [chinese.title],
    });
    // 标题本身带汉字：外文名也是别名
    expect(albumWorkOf([chinese, release("3", { ...english, votes: 100 })])).toMatchObject({
      title: chinese.title,
      chineseName: null,
      aliases: [english.title],
    });
    // 外文标题底下的两个中文叫法都是别名，评价人数多的在前
    const another = release("4", { title: "爱乐之城原声带", artist: "Justin Hurwitz", votes: 5000 });
    expect(albumWorkOf([english, another, chinese])).toMatchObject({
      title: english.title,
      chineseName: null,
      aliases: [another.title, chinese.title],
    });
    // 只差标点的算同一个名字
    expect(albumWorkOf([english, release("5", { ...chinese, title: "爱乐之城 电影原声带" })])).toMatchObject({
      chineseName: null,
      aliases: ["爱乐之城 电影原声带"],
    });
  });

  it("条目页上的“又名”照豆瓣的来：记在又名里的就是别名，和标题同是一种文字的、另一种文字的、只是在标题后面加了一段的都收", () => {
    // 只有一个版本的专辑，光靠别的版本的标题算不出别名
    const dragon = release("1", {
      title: "How To Train Your Dragon",
      artist: "John Powell",
      originalTitle: "驯龙记 电影原声",
    });
    expect(albumWorkOf([dragon])).toMatchObject({ title: dragon.title, chineseName: null, aliases: ["驯龙记 电影原声"] });
    // 标题带汉字的，外文的又名和中文的又名都是别名
    expect(
      albumWorkOf([release("2", { title: "七里香", originalTitle: "Common Jasmine Orange / 夏天的味道" })]),
    ).toMatchObject({ chineseName: null, aliases: ["Common Jasmine Orange", "夏天的味道"] });
    // 拿斜杠隔着的几个名字是几个别名，分开算
    expect(
      albumWorkOf([release("3", { title: "Drive", originalTitle: "亡命驾驶 / Drive (Original Motion Picture Soundtrack)" })]),
    ).toMatchObject({ chineseName: null, aliases: ["亡命驾驶", "Drive (Original Motion Picture Soundtrack)"] });
    // 在标题后面加了一段的、只是标题里的一截的，豆瓣记在又名里就照收
    expect(albumWorkOf([release("4", { title: "LOVE SHOT", originalTitle: "LOVE SHOT 5辑 Repackage" })])).toMatchObject({
      chineseName: null,
      aliases: ["LOVE SHOT 5辑 Repackage"],
    });
    expect(albumWorkOf([release("5", { title: "First Love (初恋)", originalTitle: "初恋" })])).toMatchObject({
      chineseName: null,
      aliases: ["初恋"],
    });
    // 和标题一模一样的、只差写法的也照收：豆瓣上就有人把名字又写进了又名
    expect(albumWorkOf([release("6", { title: "Still Fantasy", originalTitle: "Still  Fantasy" })])).toMatchObject({
      chineseName: null,
      aliases: ["Still Fantasy"],
    });
    // 一个专辑的几个条目各有各的又名，都收到作品上：主条目的在前
    expect(
      albumWorkOf([
        release("9", { title: "Viva La Vida", artist: "Coldplay", originalTitle: "Death And All His Friends" }),
        release("10", { title: "Viva la Vida", artist: "Coldplay", votes: 2498 }),
        release("11", { title: "Viva La Vida", artist: "Coldplay", originalTitle: "Viva La Vida / 玩酷人生", votes: 1698 }),
      ]),
    ).toMatchObject({ title: "Viva La Vida", chineseName: null, aliases: ["Death And All His Friends", "Viva La Vida", "玩酷人生"] });
    // 先收版本自己的标题，再收又名
    const lead = release("7", { title: "La La Land (Original Motion Picture Soundtrack)", originalTitle: "爱乐之城 电影原声" });
    expect(albumWorkOf([lead, release("8", { title: "爱乐之城：电影原声带", votes: 3000 })])).toMatchObject({
      chineseName: null,
      aliases: ["爱乐之城：电影原声带", "爱乐之城 电影原声"],
    });
  });

  it("又名照原样记，不改写、不挑：“孙燕姿同名专辑”就是这个别名；名下几个版本的又名都收，各有各的", () => {
    expect(albumWorkOf([release("1", { title: "Yan Zi", originalTitle: "孙燕姿同名专辑" })])).toMatchObject({
      chineseName: null,
      aliases: ["孙燕姿同名专辑"],
    });
    // 名下几个版本的又名都收，评价人数多的版本的在前；只写着“同名专辑”的，也是豆瓣记着的别名
    expect(
      albumWorkOf([
        release("2", { title: "Yan Zi", originalTitle: "孙燕姿同名专辑 / Yan Zi 同名专辑" }),
        release("3", { title: "Yan Zi (台灣版)", originalTitle: "首張同名專輯", votes: 1 }),
      ]),
    ).toMatchObject({ chineseName: null, aliases: ["孙燕姿同名专辑", "Yan Zi 同名专辑", "首張同名專輯"] });
    // 前面带着数字的也一样照收
    expect(albumWorkOf([release("4", { title: "19", originalTitle: "19首張同名專輯" })])).toMatchObject({
      chineseName: null,
      aliases: ["19首張同名專輯"],
    });
    // 和已经收过的名字只是写法一样的不重复；写法不一样的是另一个别名
    expect(
      albumWorkOf([
        release("5", { title: "Taylor Swift", originalTitle: "泰勒·斯威夫特同名专辑" }),
        release("6", { title: "泰勒·斯威夫特", votes: 1 }),
      ]),
    ).toMatchObject({ chineseName: null, aliases: ["泰勒·斯威夫特", "泰勒·斯威夫特同名专辑"] });
    // 同一个别名的另一种写法不重复记
    expect(
      albumWorkOf([release("7", { title: "Taylor Swift", originalTitle: "泰勒·斯威夫特 同名专辑 / 泰勒·斯威夫特同名专辑" })]),
    ).toMatchObject({ chineseName: null, aliases: ["泰勒·斯威夫特 同名专辑"] });
    // 和标题只差大小写的、和标题一模一样的，也是豆瓣记着的别名
    expect(albumWorkOf([release("8", { title: "Taylor Swift", originalTitle: "taylor swift / Taylor Swift" })])).toMatchObject({
      chineseName: null,
      aliases: ["taylor swift"],
    });
    // 全是符号的也是别名：去掉符号什么都不剩，可它就是一个名字（《Blackstar》的唱片上印着一个星号）
    expect(albumWorkOf([release("9", { title: "Blackstar", originalTitle: "★ / 黯黑秘星" })])).toMatchObject({
      chineseName: null,
      aliases: ["★", "黯黑秘星"],
    });
    expect(albumWorkOf([release("10", { title: "Symbols", originalTitle: "★ / ☆" })])).toMatchObject({
      chineseName: null,
      aliases: ["★", "☆"],
    });
    // 整个又名连着出现在标题里的不切：那是一个自己带着斜杠的名字
    expect(
      albumWorkOf([
        release("11", { title: "Fate / stay night EDテーマソング「あなたがいた森」", originalTitle: "Fate / stay night ED" }),
      ]),
    ).toMatchObject({ chineseName: null, aliases: ["Fate / stay night ED"] });
  });

  it("两个版本互为对方的别名：中文版的又名是英文名，英文版的又名是中文名。不管哪个版本排头，另一种文字的名字都在别名里", () => {
    const chinese = (votes: number) => release("1", { title: "春光乍泄", originalTitle: "Happy Together", votes });
    const english = (votes: number) => release("2", { title: "Happy Together", originalTitle: "春光乍泄", votes });
    // 中文版排头：英文名是它的又名；英文版的又名就是作品的名字，照收
    expect(albumWorkOf([chinese(1000), english(1)])).toMatchObject({
      title: "春光乍泄",
      chineseName: null,
      aliases: ["Happy Together", "春光乍泄"],
    });
    // 英文版排头：中文名是它的又名；中文版的又名就是作品的名字，照收
    expect(albumWorkOf([chinese(1), english(1000)])).toMatchObject({
      title: "Happy Together",
      chineseName: null,
      aliases: ["春光乍泄", "Happy Together"],
    });
    // 一边没写又名也没关系：另一个版本自己的名字是另一种文字的，也是别名（补上又名里没写着的）
    expect(albumWorkOf([chinese(1000), release("3", { title: "Happy Together", votes: 1 })])).toMatchObject({
      title: "春光乍泄",
      aliases: ["Happy Together"],
    });
    // 别的版本自己的名字和又名只是写法不一样的：同一个名字记一次，写法以豆瓣的又名为准
    expect(
      albumWorkOf([
        release("4", { title: "David Tao", originalTitle: "陶喆同名专辑" }),
        release("5", { title: "陶喆:同名专辑", votes: 1000 }),
      ]),
    ).toMatchObject({ title: "David Tao", aliases: ["陶喆同名专辑"] });
    // 别的版本自己的名字在前，各版本的又名在后；又名之间同一个名字先收的算
    expect(
      albumWorkOf([
        release("6", { title: "The Piano Player", originalTitle: "《钢琴玩家》" }),
        release("7", { title: "钢琴手马克西姆", originalTitle: "The Piano Player", votes: 1000 }),
        release("8", { title: "The Piano Player (影音版)", originalTitle: "钢琴玩家 / the piano player", votes: 1 }),
      ]),
    ).toMatchObject({ title: "The Piano Player", aliases: ["钢琴手马克西姆", "《钢琴玩家》", "The Piano Player"] });
  });

  it("只是写法不一样的标题不算另一个名字：简繁体、多了个“精装版”的，是版本自己的标题", () => {
    const lead = release("1", { title: "叶惠美", votes: 1000 });
    const traditional = release("2", { title: "葉惠美", votes: 500 });
    expect(albumWorkOf([lead, traditional])).toMatchObject({ title: "叶惠美", chineseName: null, aliases: [] });

    const english = release("3", { title: "We Sing. We Dance. We Steal Things.", votes: 1000 });
    const limited = release("4", {
      title: "We Sing, We Dance, We Steal Things. Limited Edition CD/DVD Set",
      votes: 100,
    });
    expect(albumWorkOf([english, limited])).toMatchObject({ title: english.title, chineseName: null, aliases: [] });
  });

  it("在标题后面加了一段标注的、只是标题里一截的，也不算另一个名字", () => {
    expect(
      albumWorkOf([release("1", { title: "H³M", votes: 1000 }), release("2", { title: "H³M(加強版)", votes: 100 })]),
    ).toMatchObject({ title: "H³M", chineseName: null, aliases: [] });
    expect(
      albumWorkOf([
        release("1", { title: "DUO 陈奕迅2010演唱会", votes: 1000 }),
        release("2", { title: "DUO", votes: 100 }),
      ]),
    ).toMatchObject({ chineseName: null, aliases: [] });
  });

  it("评价人数一样多时编号小的在前；都没有评价人数时热度是 null", () => {
    const work = albumWorkOf([release("30", { votes: 300 }), release("3", { title: "第二张", votes: 300 })]);
    expect(work.title).toBe("第二张");
    expect(albumWorkOf([release("1", { votes: null })]).popularity).toBeNull();
  });

  it("没有表演者的，作品上就没有艺术家这一栏", () => {
    expect(albumWorkOf([release("1", { artist: null })]).attributes).toEqual({ albumType: "album" });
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

describe("releaseInfo：从存着的原始资料里取归专辑要用的几项", () => {
  it("缺的、类型不对的当作没有", () => {
    expect(releaseInfo("1", {})).toEqual({
      subjectId: "1",
      title: "",
      originalTitle: null,
      artist: null,
      descriptors: [],
      genre: null,
      releaseYear: null,
      albumId: null,
      votes: null,
    });
    expect(
      releaseInfo("1", {
        title: "叶惠美",
        artist: "",
        descriptors: ["专辑", 3, "CD"],
        genre: "流行",
        releaseDate: "2003年7月31日",
        albumId: "103820",
        votes: "119496",
      }),
    ).toMatchObject({
      title: "叶惠美",
      artist: null,
      descriptors: ["专辑", "CD"],
      genre: "流行",
      releaseYear: 2003,
      albumId: "103820",
      votes: null,
    });
  });
});

// 目录里的三个作品，各带一个版本
const edition = (
  editionId: string,
  workId: string,
  overrides: Partial<ReleaseInfo> & { subjectId: string },
): AlbumEdition => ({ ...release(overrides.subjectId), ...overrides, editionId, workId });

// 目录里的一个作品，照它的这一个版本算出来的样子存着
const state = (workId: string, info: ReleaseInfo, overrides: Partial<AlbumWorkState> = {}): AlbumWorkState => ({
  id: workId,
  title: info.title,
  attributes: albumWorkOf([info]).attributes,
  popularity: info.votes,
  albumId: info.albumId,
  chineseName: null,
  aliases: [],
  checked: false,
  ...overrides,
});

describe("把整个目录重新归一遍", () => {
  const a = release("1", { albumId: "7", votes: 1000 });
  const b = release("2", { title: "葉惠美", artist: "周杰倫", albumId: "7", votes: 500 });

  it("编号一样的两个作品并成一张专辑：留排头那个版本挂着的作品，另一个腾空", () => {
    const plan = planAlbums([edition("e1", "w1", a), edition("e2", "w2", b)], [state("w1", a), state("w2", b)]);
    expect(plan.groups).toHaveLength(1);
    const [group] = plan.groups;
    expect(group.workId).toBe("w1");
    expect(group.moves).toEqual([{ editionId: "e2", from: "w2" }]);
    expect(group.emptied).toEqual(["w2"]);
    // 两张是豆瓣的编号连起来的，没有只按规矩并进来的
    expect(group.byRule).toEqual([]);
    expect(group.work).toMatchObject({ title: a.title, popularity: 1000, albumId: "7" });
  });

  it("留哪个作品看排头那个版本在谁名下：并进来的那个更热时留它，腾空的是原来那个", () => {
    const hot = release("2", { albumId: "7", votes: 9000 });
    const plan = planAlbums(
      [edition("e1", "w1", a), edition("e2", "w2", hot)],
      [state("w1", a, { albumId: "7" }), state("w2", hot)],
    );
    expect(plan.groups[0]).toMatchObject({ workId: "w2", moves: [{ editionId: "e1", from: "w1" }], emptied: ["w1"] });
  });

  it("和组里别的版本没有同一个专辑编号连着的，算只按规矩并进来的，单独标出来", () => {
    const byRule = release("3", { votes: 10 });
    const late = release("4", { votes: 20 });
    const plan = planAlbums(
      [edition("e1", "w1", a), edition("e3", "w3", byRule), edition("e4", "w4", late)],
      [state("w1", a), state("w3", byRule), state("w4", late)],
    );
    expect(plan.groups).toHaveLength(1);
    // 1 自己带着编号，可组里没有第二张和它同一个编号的：这一组整个是按规矩并的
    expect(plan.groups[0].byRule).toEqual(["1", "3", "4"]);
    expect(plan.groups[0].workId).toBe("w1");
  });

  it("编号不一样的两张专辑，标题、表演者、类型都一样也不并", () => {
    const other = release("2", { albumId: "8", votes: 500 });
    const plan = planAlbums(
      [edition("e1", "w1", a), edition("e2", "w2", other)],
      [state("w1", a), state("w2", other)],
    );
    expect(plan).toEqual({ groups: [] });
  });

  it("标题一样、表演者的写法不一样的两个作品，也并到一起，算只按规矩并的", () => {
    const english = release("1", { title: "Fearless", artist: "Taylor Swift", votes: 3000 });
    const both = release("2", { title: "Fearless", artist: "Taylor Swift 泰勒·斯威夫特", votes: 2000 });
    const plan = planAlbums(
      [edition("e1", "w1", english), edition("e2", "w2", both)],
      [state("w1", english), state("w2", both)],
    );
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({
      workId: "w1",
      moves: [{ editionId: "e2", from: "w2" }],
      emptied: ["w2"],
      byRule: ["1", "2"],
    });
  });

  it("中间那个没编号的条目，跟着先并到的、热的那一边；编号不一样的两组不连成一组", () => {
    const middle = release("3", { votes: 10 });
    const other = release("2", { albumId: "8", votes: 500 });
    const plan = planAlbums(
      [edition("e1", "w1", a), edition("e3", "w3", middle), edition("e2", "w2", other)],
      [state("w1", a), state("w3", middle), state("w2", other)],
    );
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({
      workId: "w1",
      moves: [{ editionId: "e3", from: "w3" }],
      byRule: ["1", "3"],
    });
  });

  it("一个作品名下的版本分到了两组：它跟着自己名下更热的那个版本，另一组留组里别的作品", () => {
    // w1 名下：一张专辑的排头版本（1000 票），和一个属于另一张专辑的版本（500 票）
    const split = release("2", { title: "依然范特西", artist: "周杰伦", votes: 500 });
    const plan = planAlbums(
      [edition("e1", "w1", a), edition("e2", "w1", split), edition("e3", "w3", release("4", { title: "依然范特西", artist: "周杰伦", votes: 100 }))],
      [state("w1", a), state("w3", release("4", { title: "依然范特西", artist: "周杰伦", votes: 100 }))],
    );
    expect(plan.groups).toHaveLength(1);
    // w3 跟着自己名下排头那个版本的那一组，这一组留它
    expect(plan.groups[0]).toMatchObject({ workId: "w3", moves: [{ editionId: "e2", from: "w1" }], emptied: [] });
  });

  it("一组要单独成一个作品、组里现成的作品都跟着别的组走了：新建一个", () => {
    const split = release("2", { title: "依然范特西", artist: "周杰伦", votes: 100 });
    const plan = planAlbums(
      [edition("e1", "w1", a), edition("e2", "w1", split)],
      [state("w1", a)],
    );
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({ workId: null, moves: [{ editionId: "e2", from: "w1" }], emptied: [] });
  });

  it("版本都在该在的作品下、作品资料也对：什么都不用动", () => {
    const single = release("1", { albumId: "7" });
    expect(planAlbums([edition("e1", "w1", single)], [state("w1", single)])).toEqual({ groups: [] });
    // 已经并好的
    const merged = albumWorkOf([a, b]);
    const done: AlbumWorkState = {
      id: "w1",
      title: merged.title,
      attributes: merged.attributes,
      popularity: 1000,
      albumId: "7",
      chineseName: null,
      aliases: [],
      checked: false,
    };
    expect(
      planAlbums([edition("e1", "w1", a), edition("e2", "w1", b)], [done, state("w2", b, { title: "" })]),
    ).toEqual({ groups: [] });
  });

  it("按版本的标题和又名算出来的别名和作品上存着的不一样：改作品；人工核对过的名字不动", () => {
    // 外文名的那个版本是靠豆瓣的专辑编号并进来的（标题不一样，按规矩并不到一起）
    const lead = release("1", { votes: 1000, albumId: "9" });
    const named = release("2", { title: "Fantasy", votes: 500, albumId: "9" });
    const editions = [edition("e1", "w1", lead), edition("e2", "w1", named)];
    // 已经并在一起，可作品上还没记别名
    const work = albumWorkOf([lead, named]);
    expect(work.chineseName).toBeNull();
    expect(work.aliases).toEqual(["Fantasy"]);
    const plan = planAlbums(editions, [state("w1", lead, { popularity: 1000, albumId: "9" })]);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({ workId: "w1", moves: [], emptied: [], work });
    // 存着的和算出来的一样：不用动
    expect(
      planAlbums(editions, [
        state("w1", lead, { popularity: 1000, albumId: "9", aliases: work.aliases }),
      ]),
    ).toEqual({ groups: [] });
    // 以前按老规矩记成中文名的：改成别名
    expect(
      planAlbums(editions, [
        state("w1", lead, { popularity: 1000, albumId: "9", chineseName: "Fantasy" }),
      ]),
    ).toMatchObject({ groups: [{ workId: "w1", work }] });
    // 名字是人工核对过的：不按版本的标题重算，也不算对不上
    expect(
      planAlbums(editions, [
        state("w1", lead, { popularity: 1000, albumId: "9", aliases: ["人工核对的"], checked: true }),
      ]),
    ).toEqual({ groups: [] });
  });

  it("作品上记着的标题、资料、热度、编号和名下的版本对不上：只改作品，不挪版本", () => {
    const stale = state("w1", a, { title: "葉惠美", attributes: { artist: "别人" }, popularity: 3, albumId: null });
    const plan = planAlbums([edition("e1", "w1", a)], [stale]);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({ workId: "w1", moves: [], emptied: [], work: albumWorkOf([a]) });
  });

  it("没有标题的版本不归组：很早以前导进来的，原始资料里没有唱片名", () => {
    const untitled = release("3", { title: "", votes: 1 });
    const plan = planAlbums(
      [edition("e1", "w1", a), edition("e3", "w3", untitled)],
      [state("w1", a), state("w3", untitled)],
    );
    expect(plan).toEqual({ groups: [] });
  });
});
