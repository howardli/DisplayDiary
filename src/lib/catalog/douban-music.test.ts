import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../categories/registry.ts";
import { parseLayer } from "../categories/validation.ts";
import {
  GENRE_MIN_RATING,
  GENRE_MIN_VOTES,
  isClassic,
  mergeMusic,
  parseMusicListPage,
  splitMusicInfo,
  toMusicWork,
  type DoubanMusic,
} from "./douban-music.ts";

// 从真实的榜单页上裁下来的片段，只留了解析要用的部分。

// listedAt 是榜单自己给这一条编的号，写在链接上；null 表示链接上没有编号
const musicRow = (
  id: string,
  titleHtml: string,
  info: string,
  rating: string,
  votes: string,
  listedAt: string | null = "0",
) => {
  const onclick =
    listedAt === null
      ? ""
      : ` onclick="moreurl(this,{from:'music_subject_search',query:'',subject_id:'${id}',i:'${listedAt}'})"`;
  return `
<table width="100%%">
  <tr class="item" id="${id}">
    <td width="100" valign="top">
      <a class="nbg" href="https://music.douban.com/subject/${id}/"${onclick} title="x">
        <img src="https://img3.doubanio.com/view/subject/s/public/s${id}.jpg" alt="x" style="width: 80px; max-height: 120px;" />
      </a>
    </td>
    <td valign="top">
      <div class="pl2">
        <a href="https://music.douban.com/subject/${id}/"${onclick}>
            ${titleHtml}
       </a>
        <p class="pl">${info}</p>
        <div class="star clearfix"><span class="allstar45"></span><span class="rating_nums">${rating}</span>
          <span class="pl">
            (
                    ${votes}人评价
            )
          </span>
        </div>
      </div>
    </td>
  </tr>
</table>
<div id="collect_form_${id}"></div>
<p class="ul"></p>`;
};

const fantasy = musicRow(
  "1406522",
  "范特西",
  "周杰伦 / 2001-09-14 / 专辑 / CD / 流行",
  "9.5",
  "192460",
  "26",
);
const hebe = musicRow(
  "2995812",
  "We Sing. We Dance. We Steal Things.",
  "Jason Mraz / 2008-05-13 / Import / Audio CD / 民谣",
  "9.1",
  "117171",
  "25",
);
const omnipotent = musicRow(
  "5344708",
  `万能青年旅店
    <span style="font-size:12px;">Omnipotent Youth Society</span>`,
  "万能青年旅店 / 2010-11-12 / 专辑 / CD / 摇滚",
  "9.5",
  "100151",
);

describe("解析音乐榜单页", () => {
  it("Top 250 上的每一张都能读出来，名次是榜单自己的编号加一", () => {
    expect(parseMusicListPage(hebe + fantasy)).toEqual([
      {
        subjectId: "2995812",
        title: "We Sing. We Dance. We Steal Things.",
        originalTitle: null,
        artist: "Jason Mraz",
        releaseDate: "2008-05-13",
        descriptors: ["Import", "Audio CD"],
        genre: "民谣",
        coverUrl: "https://img3.doubanio.com/view/subject/l/public/s2995812.jpg",
        rating: 9.1,
        votes: 117171,
        rank: 26,
        tags: [],
      },
      expect.objectContaining({ subjectId: "1406522", title: "范特西", rank: 27 }),
    ]);
  });

  it("榜单自己空掉一个位置时，名次跟着榜单的编号走，不错位", () => {
    const row = (id: string, listedAt: string) =>
      musicRow(id, `唱片 ${id}`, `歌手 ${id} / 2001 / 专辑 / CD / 流行`, "9.0", "1000", listedAt);

    expect(parseMusicListPage(row("1", "23") + row("2", "25")).map((music) => music.rank)).toEqual(
      [24, 26],
    );
  });

  it("链接上没有编号时，按这一页从第几条开始数", () => {
    const html = musicRow("1", "唱片", "歌手 / 2001 / 专辑 / CD / 流行", "9.0", "1000", null);

    expect(parseMusicListPage(html, { start: 50 })[0].rank).toBe(51);
  });

  it("标签页上的条目带着标签，没有名次，外文名在小一号的字里", () => {
    expect(parseMusicListPage(omnipotent, { tag: "摇滚" })).toEqual([
      {
        subjectId: "5344708",
        title: "万能青年旅店",
        originalTitle: "Omnipotent Youth Society",
        artist: "万能青年旅店",
        releaseDate: "2010-11-12",
        descriptors: ["专辑", "CD"],
        genre: "摇滚",
        coverUrl: "https://img3.doubanio.com/view/subject/l/public/s5344708.jpg",
        rating: 9.5,
        votes: 100151,
        rank: null,
        tags: ["摇滚"],
      },
    ]);
  });

  it("说明那一行长短不一，日期有好几种写法，没有日期也认得出来", () => {
    expect(splitMusicInfo("陈绮贞 / 2005年9月24日 / 专辑 / CD / 流行")).toEqual({
      artist: "陈绮贞",
      releaseDate: "2005年9月24日",
      descriptors: ["专辑", "CD"],
      genre: "流行",
    });
    expect(splitMusicInfo("痛仰 / 2008-10 / 专辑 / CD / 摇滚")).toMatchObject({
      releaseDate: "2008-10",
      genre: "摇滚",
    });
    expect(splitMusicInfo("Adele / 2000 / 专辑 / CD / 流行")).toMatchObject({
      releaseDate: "2000",
    });
    expect(
      splitMusicInfo("Glen Hansard,Marketa Irglova / 2007-05-22 / Soundtrack / CD / 原声"),
    ).toMatchObject({
      artist: "Glen Hansard,Marketa Irglova",
      descriptors: ["Soundtrack", "CD"],
      genre: "原声",
    });
    expect(splitMusicInfo("某人 / 现场")).toEqual({
      artist: "某人",
      releaseDate: null,
      descriptors: [],
      genre: "现场",
    });
  });

  it("页面被拦截或什么都没有时返回空数组", () => {
    expect(parseMusicListPage("<html><body>请登录</body></html>")).toEqual([]);
  });
});

describe("按流派取时的筛选和合并", () => {
  const base: DoubanMusic = {
    subjectId: "1",
    title: "夜空中最亮的星",
    originalTitle: null,
    artist: "逃跑计划",
    releaseDate: "2011-04-12",
    descriptors: ["单曲", "数字(Digital)"],
    genre: "摇滚",
    coverUrl: null,
    rating: 9.2,
    votes: 66869,
    rank: null,
    tags: ["摇滚"],
  };

  it("评分和评价人数都够得上才算经典", () => {
    expect(GENRE_MIN_RATING).toBe(8);
    expect(GENRE_MIN_VOTES).toBe(1000);
    expect(isClassic(base)).toBe(true);
    expect(isClassic({ ...base, rating: 7.9 })).toBe(false);
    expect(isClassic({ ...base, votes: 300 })).toBe(false);
    expect(isClassic({ ...base, rating: null })).toBe(false);
  });

  it("Top 250 和标签页上的同一张唱片合成一条：名次和标签都留着，资料以新读到的为准", () => {
    const merged = mergeMusic({ ...base, rank: 150, tags: [], votes: 60000 }, { ...base });

    expect(merged).toMatchObject({ rank: 150, tags: ["摇滚"], votes: 66869 });
    expect(mergeMusic(merged, { ...base, tags: ["民谣"] }).tags).toEqual(["摇滚", "民谣"]);
  });

  it("新读到的那条缺了什么，就用原来那条的", () => {
    const merged = mergeMusic(base, { ...base, originalTitle: null, rating: null, descriptors: [] });

    expect(merged).toMatchObject({ rating: 9.2, descriptors: ["单曲", "数字(Digital)"] });
    expect(mergeMusic(undefined, base)).toBe(base);
  });
});

describe("映射成唱片类别的作品", () => {
  it("艺术家在作品层，流派和名次放在 raw 里", () => {
    const [top] = parseMusicListPage(hebe);
    const [tag] = parseMusicListPage(omnipotent, { tag: "摇滚" });
    const work = toMusicWork(tag);

    expect(work).toMatchObject({
      category: "music",
      title: "万能青年旅店",
      attributes: { artist: "万能青年旅店" },
      source: "douban-music",
      externalId: "5344708",
      popularity: 100151,
      raw: { tags: ["摇滚"], rank: null, genre: "摇滚" },
    });
    expect(parseLayer(work.attributes, CATEGORIES.music, "work")).toEqual({
      ok: true,
      value: { artist: "万能青年旅店" },
    });
    expect(toMusicWork(top).raw).toMatchObject({ rank: 26, tags: [] });
  });

  it("之前导过时，旧资料里的流派标签累加，这次没有名次就留原来的", () => {
    // 这次只在流派页上读到它：名次留旧资料里的，标签两边合起来
    const [tag] = parseMusicListPage(omnipotent, { tag: "摇滚" });
    const onlyTag = toMusicWork(tag).mergeRaw?.({ tags: ["摇滚", "民谣"], rank: 150 });
    expect(onlyTag).toMatchObject({ tags: ["摇滚", "民谣"], rank: 150 });

    // 这次只在 Top 250 上读到它：名次用这次的，旧的标签留着自己那份
    const [top] = parseMusicListPage(hebe);
    const onlyTop = toMusicWork(top).mergeRaw?.({ tags: ["爵士"], rank: 3 });
    expect(onlyTop).toMatchObject({ tags: ["爵士"], rank: 26 });
  });

  it("缺的字段就空着，不会编一个出来", () => {
    const [album] = parseMusicListPage(fantasy);
    expect(toMusicWork({ ...album, artist: null }).attributes).toEqual({});
  });
});
