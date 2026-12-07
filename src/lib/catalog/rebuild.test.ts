import { describe, expect, it } from "vitest";
import { planBinding, planMusic, groupBooks, type BookWork, type MusicState } from "./rebuild.ts";
import { samePerson } from "../works/title-keys.ts";

// 一个唱片的版本当初导进来时的样子：版本层是空的，那一行没写流派、最后一段是介质，被当成了流派
const imported: MusicState = {
  editionId: "e1",
  workId: "w1",
  workTitle: "范特西",
  subjectId: "1406522",
  rowId: "r1",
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
  });

  it("版本名按作品的标题算：条目的标题和作品的不一样时，版本名是条目的标题", () => {
    const retitled = { ...imported, raw: { ...imported.raw, title: "范特西 (再版)" } };
    expect(planMusic(retitled)!.next.attributes).toMatchObject({ editionName: "范特西 (再版)" });
    // 这个版本要并到标题是《范特西 (再版)》的作品下：按并过去以后的标题算，没有版本名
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

describe("同一本书分成了几个作品", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 10, n));
  const book = (
    id: string,
    title: string,
    author: string | null,
    popularity: number | null,
    editions = 1,
    created = 27,
    editionAuthors: readonly string[] = [],
  ): BookWork => ({
    id,
    title,
    author,
    editionAuthors,
    popularity,
    editions,
    createdAt: day(created),
  });

  it("书名只差标点、作者只差国别标记的算同一本：留热度最大的，热度取几个里最大的", () => {
    const groups = groupBooks([
      book("a", "2001：太空漫游", "[英] 阿瑟·克拉克", 27752),
      book("b", "2001太空漫游", "[英] 阿瑟·克拉克", 8135),
      book("c", "无人生还", "[英] 阿加莎·克里斯蒂", 172200),
      book("d", "无人生还", "阿加莎·克里斯蒂", 10292),
      book("e", "苏菲的世界", "[挪] 乔斯坦·贾德", 65300),
      book("f", "苏菲的世界", "[挪威] 乔斯坦·贾德", 15998),
      book("g", "百年孤独", "[哥伦比亚] 加西亚·马尔克斯", 200000),
    ]);
    expect(groups.map((group) => [group.keep.id, group.removed.map((work) => work.id), group.popularity])).toEqual([
      ["a", ["b"], 27752],
      ["c", ["d"], 172200],
      ["e", ["f"], 65300],
    ]);
  });

  it("名字本身写得不一样的、书名一样的另一本书，都不算同一本", () => {
    expect(
      groupBooks([
        book("a", "卡拉马佐夫兄弟", "[俄] 陀思妥耶夫斯基", 57238),
        book("b", "卡拉马佐夫兄弟", "[俄] 费奥多尔·陀思妥耶夫斯基", 30288),
        book("c", "人生", "路遥", 30000),
        book("d", "人生", "某别人", 20000),
      ]),
    ).toEqual([]);
  });

  it("作者是同一个人、写法不一样的也算同一本：一边只有英文名另一边两个都写的，后面多带了别的写法的；隔着中间那个连得上的也并成一组", () => {
    const groups = groupBooks([
      book("a", "最好的告别", "[美] 阿图·葛文德（Atul Gawande）", 20000),
      book("b", "最好的告别", "Atul Gawande", 500),
      // 书名一样，作者是另一个人：不并
      book("c", "最好的告别", "阿加莎·克里斯蒂 (Agatha Christie)", 100),
      // 只有英文名的和只有中文名的直接比不是一个人，可都和中间那个（两个名字都写的）是同一个人
      book("e", "Fearless", "Taylor Swift", 1000),
      book("f", "Fearless", "Taylor Swift 泰勒·斯威夫特", 900),
      book("g", "Fearless", "泰勒·斯威夫特", 800),
    ]);
    expect(groups.map((group) => [group.keep.id, group.removed.map((work) => work.id), group.popularity])).toEqual([
      ["a", ["b"], 20000],
      ["e", ["f", "g"], 1000],
    ]);
  });

  it("名下一个作者都认不出的不并：没有作者就没法确认是同一本书", () => {
    expect(
      groupBooks([book("a", "论语", null, 100), book("b", "论语", null, 50), book("c", "论语", "孔子", 20)]),
    ).toEqual([]);
  });

  it("作者也看名下各个版本自己的：一个只有中文名、一个只有英文名的，作品上的作者对不上，靠版本上两个名字都写的那一个连起来", () => {
    // 只看作品上记的作者，这两个是两个人（见 title-keys.ts 的 samePerson）
    expect(samePerson("阿加莎·克里斯蒂", "Agatha Christie")).toBe(false);
    const groups = groupBooks([
      book("a", "无人生还", "阿加莎·克里斯蒂", 172200),
      book("b", "无人生还", "Agatha Christie", 10292, 1, 27, ["[英] 阿加莎·克里斯蒂 (Agatha Christie)"]),
    ]);
    expect(groups.map((group) => [group.keep.id, group.removed.map((work) => work.id)])).toEqual([["a", ["b"]]]);
    // 作品上没有作者的，名下版本有作者也算
    expect(
      groupBooks([book("c", "书", null, 100, 1, 27, ["某人"]), book("d", "书", "某人", 50)]).map((group) => group.keep.id),
    ).toEqual(["c"]);
  });

  it("一样热时留版本多的，再留先导进来的", () => {
    const [group] = groupBooks([
      book("late", "书", "某人", null, 1, 28),
      book("early", "书", "某人", null, 1, 27),
      book("many", "书", "某人", null, 2, 29),
    ]);
    expect(group.keep.id).toBe("many");
    expect(group.removed.map((work) => work.id).sort()).toEqual(["early", "late"]);
    // 都没有热度时热度留空，不是 0
    expect(group.popularity).toBeNull();
    const [tie] = groupBooks([book("late", "书", "某人", 100, 1, 28), book("early", "书", "某人", 100, 1, 27)]);
    expect(tie.keep.id).toBe("early");
  });
});
