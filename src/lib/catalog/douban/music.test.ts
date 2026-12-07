import { describe, expect, it } from "vitest";
import { parseLayer } from "../../templates/validation.ts";
import {
  GENRE_MIN_RATING,
  GENRE_MIN_VOTES,
  isClassic,
  mergeMusic,
  parseMusicListPage,
  parseMusicSubjectPage,
  splitMusicInfo,
  type DoubanMusic,
} from "./music.ts";
import { albumWorkOf, releaseInfo } from "../music-albums.ts";
import { normalizeDate } from "../../core/partial-date.ts";
import { BUILT_IN } from "../../templates/built-in.ts";
import {
  musicFormat,
  musicFromRaw,
  musicMediaFormat,
  toMusicEdition,
  toMusicRelease,
} from "./music-release.ts";
import { sortGenre } from "./music-genre.ts";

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
    // 只写到月、或者只写到年的也算日期，不留到说明里
    expect(splitMusicInfo("苏打绿 / 2005年9月 / 国语 / CD")).toEqual({
      artist: "苏打绿",
      releaseDate: "2005年9月",
      // 这一行没有写流派：最后一段是介质，留在说明里
      descriptors: ["国语", "CD"],
      genre: null,
    });
    expect(splitMusicInfo("窦唯 / 1999年 / 专辑 / CD / 摇滚")).toMatchObject({
      releaseDate: "1999年",
      descriptors: ["专辑", "CD"],
    });
    expect(
      splitMusicInfo("Glen Hansard,Marketa Irglova / 2007-05-22 / Soundtrack / CD / 原声"),
    ).toMatchObject({
      artist: "Glen Hansard,Marketa Irglova",
      descriptors: ["Soundtrack", "CD"],
      genre: "原声",
    });
    // 最后一段是专辑类型、介质的，说明这一行没有写流派
    expect(splitMusicInfo("某人 / 现场")).toEqual({
      artist: "某人",
      releaseDate: null,
      descriptors: ["现场"],
      genre: null,
    });
    expect(splitMusicInfo("Adele / Import / Audio CD")).toMatchObject({
      descriptors: ["Import", "Audio CD"],
      genre: null,
    });
  });

  it("名字里带着斜杠的（AC/DC、放克/灵歌）不被切开：分隔符是前后带空格的斜杠", () => {
    expect(splitMusicInfo("AC/DC / 1980-07-25 / 专辑 / CD / 摇滚")).toEqual({
      artist: "AC/DC",
      releaseDate: "1980-07-25",
      descriptors: ["专辑", "CD"],
      genre: "摇滚",
    });
    expect(splitMusicInfo("Various Artists / 1997-12 / 选集 / CD / 放克/灵歌")).toEqual({
      artist: "Various Artists",
      releaseDate: "1997-12",
      descriptors: ["选集", "CD"],
      genre: "放克/灵歌",
    });
  });

  it("括号里拿斜杠隔开的几位表演者是歌手的一部分，不被切开", () => {
    expect(splitMusicInfo("福祿壽（周俊偉 / 金木義則 / 范晓萱） / 2003 / 专辑 / CD")).toEqual({
      artist: "福祿壽（周俊偉 / 金木義則 / 范晓萱）",
      releaseDate: "2003",
      descriptors: ["专辑", "CD"],
      genre: null,
    });
  });

  it("月、日之间的斜杠和分隔符长得一样的日期，被切成几段也拼得回去", () => {
    expect(splitMusicInfo("林一峰 / 10 / 2004 / 专辑 / CD")).toMatchObject({
      artist: "林一峰",
      releaseDate: "10 / 2004",
      descriptors: ["专辑", "CD"],
    });
    expect(splitMusicInfo("Kings of Convenience / 19 / 03 / 2001 / 专辑 / Audio CD")).toMatchObject({
      artist: "Kings of Convenience",
      releaseDate: "19 / 03 / 2001",
      descriptors: ["专辑", "Audio CD"],
    });
    // 年在前的也是：整个日期被切成三段
    expect(splitMusicInfo("周杰伦 / 2001 / 09 / 14 / 专辑 / CD / 流行")).toMatchObject({
      artist: "周杰伦",
      releaseDate: "2001 / 09 / 14",
      descriptors: ["专辑", "CD"],
      genre: "流行",
    });
    // 拼起来不是日期的几段数字照旧是说明
    expect(splitMusicInfo("某人 / 10 / 200 / 专辑")).toMatchObject({
      artist: "某人",
      releaseDate: null,
      descriptors: ["10", "200", "专辑"],
      genre: null,
    });
  });

  it("没有表演者的（合辑、原声带），这一行直接从日期开始：日期还是日期，艺术家空着", () => {
    expect(splitMusicInfo("2009-03-24 / 专辑 / Audio CD / 原声")).toEqual({
      artist: null,
      releaseDate: "2009-03-24",
      descriptors: ["专辑", "Audio CD"],
      genre: "原声",
    });
    expect(splitMusicInfo("2004 / 专辑 / CD")).toMatchObject({ artist: null, releaseDate: "2004" });
    // 开头和后面各有一个日期：开头那个是乐团的名字
    expect(splitMusicInfo("1976 / 2000 / Audio CD")).toEqual({
      artist: "1976",
      releaseDate: "2000",
      descriptors: ["Audio CD"],
      genre: null,
    });
  });

  it("没有艺术家的唱片，作品上就没有艺术家这一栏；别的照条目上写的算", () => {
    const release = toMusicRelease({
      subjectId: "1",
      title: "汉娜·蒙塔娜",
      originalTitle: null,
      artist: null,
      releaseDate: "2009-03-24",
      descriptors: ["专辑"],
      genre: "流行",
      coverUrl: null,
      rating: null,
      votes: null,
      rank: null,
      tags: [],
    });
    const work = albumWorkOf([releaseInfo("1", release.raw)]);
    expect(work.attributes).toEqual({ albumType: "album", firstReleaseYear: 2009, genre: "流行" });
    expect(work.title).toBe("汉娜·蒙塔娜");
  });

  it("页面被拦截或什么都没有时返回空数组", () => {
    expect(parseMusicListPage("<html><body>请登录</body></html>")).toEqual([]);
  });
});

describe("解析唱片条目页", () => {
  // 从真实的条目页上裁下来的片段，只留了解析要用的部分。
  const yeHuiMei = `
<html><head>
  <meta property="og:image" content="https://img2.doubanio.com/view/subject/m/public/s29265961.jpg">
</head><body>
  <h1>
    <span>叶惠美</span>
    <div class="clear"></div>
  </h1>
  <div id="mainpic">
    <a class="nbg" href="https://img2.doubanio.com/view/subject/m/public/s29265961.jpg" title="点击看大图">
      <img src="https://img2.doubanio.com/view/subject/m/public/s29265961.jpg" alt="叶惠美" rel="v:photo">
    </a>
  </div>
  <div id="info" class="ckd-collect">
    <span class="pl">又名:</span>&nbsp;葉惠美
    <br />
    <span>
      <span class="pl">
        表演者:
        <a href="/search?q=%E5%91%A8%E6%9D%B0%E4%BC%A6&amp;sid=1406522">周杰伦</a>
      </span>
    </span>
    <br/>
    <span class="pl">流派:</span>&nbsp;流行
    <br />
    <span class="pl">专辑类型:</span>&nbsp;专辑
    <br />
    <span class="pl">介质:</span>&nbsp;CD
    <br />
    <span class="pl">发行时间:</span>&nbsp;2003-07-31
    <br />
    <span class="pl">出版者:</span>&nbsp;Sony Music
    <br />
    <span class="pl">唱片数:</span>&nbsp;1
    <br />
    <span class="pl">条形码:</span>&nbsp;9787799411934
    <br />
    <span class="pl">ISRC(中国):</span>&nbsp;CNE040350500
    <br />
    <span class="pl">其他版本:</span>&nbsp;
    <a href="https://music.douban.com/subject/3272929/">葉惠美</a>
    （<a href="/albums/103820">全部</a>）
    <br>
  </div>
  <div class="track-list">
    <ul class="track-items indent">
      <li class="indent" data-track-order="1.">以父之名</li>
      <li class="indent" data-track-order="2.">懦夫</li>
      <li class="indent" data-track-order="3.">晴天</li>
    </ul>
  </div>
  <div class="indent" id="link-report">
    <span class="short">
      <span property="v:summary">　　华语歌坛顶尖创作人联手打造<br/>　　一段…</span>
      <a href="javascript:void(0)" class="j a_show_full">(展开全部)</a>
    </span>
    <span class="all hidden">　　华语歌坛顶尖创作人联手打造<br/>　　第二段　　原来这里连着两个全角空格 <br/></span>
  </div>
  <div class="rating_wrap clearbox" rel="v:rating">
    <strong class="ll rating_num" property="v:average">9.3</strong>
    <a href="comments" class="rating_people"><span property="v:votes">119496</span>人评价</a>
  </div>
</body></html>`;

  it("标题、表演者、流派、发行时间、评分都读出来，封面换成大图", () => {
    expect(parseMusicSubjectPage(yeHuiMei, "1406522")).toEqual({
      subjectId: "1406522",
      title: "叶惠美",
      originalTitle: "葉惠美",
      artist: "周杰伦",
      releaseDate: "2003-07-31",
      // 和榜单页上的顺序一样：专辑类型在前，介质在后
      descriptors: ["专辑", "CD"],
      genre: "流行",
      coverUrl: "https://img2.doubanio.com/view/subject/l/public/s29265961.jpg",
      rating: 9.3,
      votes: 119496,
      rank: null,
      tags: [],
      label: "Sony Music",
      barcode: "9787799411934",
      discs: 1,
      isrc: "CNE040350500",
      // 页面上链到的另一个条目，和“（全部）”链到的专辑页编号
      otherVersions: ["3272929"],
      albumId: "103820",
      // 曲目每首一行；简介取藏在 span.all 里的全文，段落照原样留着，段里的空白归成一个空格
      tracks: ["以父之名", "懦夫", "晴天"],
      summary: "华语歌坛顶尖创作人联手打造\n第二段 原来这里连着两个全角空格",
      fromSubject: true,
    });
  });

  it("两碟的曲目：分碟的标题没有编号，也占一行；简介只有一段时读那一段；页面上没有的不编出来", () => {
    const html = `
      <h1><span>精选</span></h1>
      <div id="info"><span class="pl">唱片数:</span>&nbsp;2<br/></div>
      <div class="track-list">
        <ul class="track-items indent">
          <li class="indent" data-track-order="">CD1：</li>
          <li class="indent" data-track-order="1.">今天没回家</li>
          <li class="indent" data-track-order="">CD2：</li>
          <li class="indent" data-track-order="2.">天天</li>
        </ul>
      </div>
      <div class="indent" id="link-report">
        <span class="short"><span property="v:summary">　　只有一段的简介<br/>　　第二行</span> <a class="j a_show_full">(展开全部)</a></span>
      </div>`;
    expect(parseMusicSubjectPage(html, "1")).toMatchObject({
      discs: 2,
      tracks: ["CD1：", "今天没回家", "CD2：", "天天"],
      summary: "只有一段的简介\n第二行",
      isrc: null,
      otherVersions: [],
      albumId: null,
    });
    expect(parseMusicSubjectPage('<h1><span>x</span></h1><div id="info"></div><div class="track-list"><ul class="track-items"></ul></div>', "1")).toMatchObject({
      discs: null,
      tracks: undefined,
      summary: null,
    });
  });

  it("好几位表演者各占一行，合在一起；条形码带着分隔符就去掉", () => {
    const html = `
      <h1><span>合集</span></h1>
      <div id="info">
        <span class="pl">表演者:</span>&nbsp;<a>甲</a><br/>
        <span class="pl">表演者:</span>&nbsp;<a>乙</a><br/>
        <span class="pl">表演者:</span>&nbsp;丙<br/>
        <span class="pl">条形码:</span>&nbsp;4 988001 234567<br/>
      </div>`;
    const music = parseMusicSubjectPage(html, "1");
    expect(music).toMatchObject({ artist: "甲、乙、丙", barcode: "4988001234567" });
    expect(parseMusicSubjectPage('<h1><span>x</span></h1><div id="info">条形码: 不详<br/></div>', "1")?.barcode).toBeNull();
  });

  it("不是条目页（被拦住、什么都没有）时返回 null；没有评分时是 null 而不是 0", () => {
    expect(parseMusicSubjectPage("<html><body>检测到异常请求</body></html>", "1")).toBeNull();
    expect(parseMusicSubjectPage("", "1")).toBeNull();
    const bare = parseMusicSubjectPage('<h1><span>冷门</span></h1><div id="info"></div>', "1");
    expect(bare).toMatchObject({
      title: "冷门",
      artist: null,
      rating: null,
      votes: null,
      label: null,
      discs: null,
      isrc: null,
      otherVersions: [],
      albumId: null,
      tracks: undefined,
      summary: null,
    });
  });

  it("映射成要写进目录的资料时，条目页上独有的几项和“读过条目页”的记号跟着进 raw", () => {
    const release = toMusicRelease(parseMusicSubjectPage(yeHuiMei, "1406522")!);
    expect(release.raw).toMatchObject({
      page: "subject",
      discs: 1,
      isrc: "CNE040350500",
      otherVersions: ["3272929"],
      albumId: "103820",
      tracks: ["以父之名", "懦夫", "晴天"],
      summary: "华语歌坛顶尖创作人联手打造\n第二段 原来这里连着两个全角空格",
    });
    expect(release.raw).toMatchObject({
      title: "叶惠美",
      coverUrl: "https://img2.doubanio.com/view/subject/l/public/s29265961.jpg",
      label: "Sony Music",
      barcode: "9787799411934",
      genre: "流行",
      releaseDate: "2003-07-31",
    });
    // 作品按这一个版本算：艺术家、专辑类型、首发年份、流派在作品层，热度是评价人数，豆瓣的专辑编号记在作品上。
    // 唱片不挑中文名：条目页上的“又名”是繁体写法，照收当别名
    const work = albumWorkOf([releaseInfo("1406522", release.raw)]);
    expect(work).toEqual({
      title: "叶惠美",
      attributes: { artist: "周杰伦", albumType: "album", firstReleaseYear: 2003, genre: "流行" },
      popularity: 119496,
      albumId: "103820",
      chineseName: null,
      aliases: ["葉惠美"],
    });
    expect(parseLayer(work.attributes, BUILT_IN.music, "work")).toEqual({
      ok: true,
      value: { artist: "周杰伦", albumType: "album", firstReleaseYear: 2003, genre: "流行" },
    });
    // 之前从榜单页导过（有标签和名次），这次从条目页又读了一遍：标签和名次留着，新读到的补上
    expect(release.mergeRaw({ tags: ["流行"], rank: 15 })).toMatchObject({
      tags: ["流行"],
      rank: 15,
      label: "Sony Music",
    });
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

  it("榜单页上的那一条再从条目页读一遍：名次和标签留着，条目页上独有的几项都在", () => {
    const fromList = { ...base, rank: 150, tags: ["摇滚", "民谣"] };
    const fromSubject: DoubanMusic = {
      ...base,
      rank: null,
      tags: [],
      label: "某唱片",
      discs: 1,
      tracks: ["夜空中最亮的星"],
      albumId: "1",
      fromSubject: true,
    };
    expect(mergeMusic(fromList, fromSubject)).toMatchObject({
      rank: 150,
      tags: ["摇滚", "民谣"],
      label: "某唱片",
      discs: 1,
      tracks: ["夜空中最亮的星"],
      albumId: "1",
      fromSubject: true,
    });
  });

  it("新读到的那条缺了什么，就用原来那条的", () => {
    const merged = mergeMusic(base, { ...base, originalTitle: null, rating: null, descriptors: [] });

    expect(merged).toMatchObject({ rating: 9.2, descriptors: ["单曲", "数字(Digital)"] });
    expect(mergeMusic(undefined, base)).toBe(base);
  });
});

describe("映射成要写进目录的资料", () => {
  it("艺术家在作品层，流派和名次放在 raw 里", () => {
    const [top] = parseMusicListPage(hebe);
    const [tag] = parseMusicListPage(omnipotent, { tag: "摇滚" });
    const release = toMusicRelease(tag);

    expect(release.raw).toMatchObject({
      title: "万能青年旅店",
      artist: "万能青年旅店",
      tags: ["摇滚"],
      rank: null,
      genre: "摇滚",
    });
    const work = albumWorkOf([releaseInfo("5344708", release.raw)]);
    expect(work).toEqual({
      title: "万能青年旅店",
      attributes: { artist: "万能青年旅店", albumType: "album", firstReleaseYear: 2010, genre: "摇滚" },
      popularity: 100151,
      albumId: null,
      chineseName: null,
      // 标题后面小一号的那个外文名是别名
      aliases: ["Omnipotent Youth Society"],
    });
    expect(parseLayer(work.attributes, BUILT_IN.music, "work")).toEqual({
      ok: true,
      value: { artist: "万能青年旅店", albumType: "album", firstReleaseYear: 2010, genre: "摇滚" },
    });
    expect(toMusicRelease(top).raw).toMatchObject({ rank: 26, tags: [] });
  });

  it("之前导过时，旧资料里的流派标签累加，这次没有名次就留原来的", () => {
    // 这次只在流派页上读到它：名次留旧资料里的，标签两边合起来
    const [tag] = parseMusicListPage(omnipotent, { tag: "摇滚" });
    const onlyTag = toMusicRelease(tag).mergeRaw?.({ tags: ["摇滚", "民谣"], rank: 150 });
    expect(onlyTag).toMatchObject({ tags: ["摇滚", "民谣"], rank: 150 });

    // 这次只在 Top 250 上读到它：名次用这次的，旧的标签留着自己那份
    const [top] = parseMusicListPage(hebe);
    const onlyTop = toMusicRelease(top).mergeRaw?.({ tags: ["爵士"], rank: 3 });
    expect(onlyTop).toMatchObject({ tags: ["爵士"], rank: 26 });
  });

  it("缺的字段就空着，不会编一个出来", () => {
    const [album] = parseMusicListPage(fantasy);
    expect(albumWorkOf([releaseInfo(album.subjectId, toMusicRelease({ ...album, artist: null }).raw)]).attributes).toEqual({
      albumType: "album",
      firstReleaseYear: 2001,
      genre: "流行",
    });
  });
});

describe("发行日期的写法", () => {
  it("各种写法都整理成 2019、2019-10、2019-10-05", () => {
    expect(normalizeDate("2004")).toBe("2004");
    expect(normalizeDate("2009-03-24")).toBe("2009-03-24");
    expect(normalizeDate("2008/10")).toBe("2008-10");
    expect(normalizeDate("2005年9月24日")).toBe("2005-09-24");
    expect(normalizeDate("2005年9月")).toBe("2005-09");
    expect(normalizeDate("1999年")).toBe("1999");
    // 位数够的连写、全角的点横线、多出来的横线也认
    expect(normalizeDate("20061121")).toBe("2006-11-21");
    expect(normalizeDate("2005．04．14")).toBe("2005-04-14");
    expect(normalizeDate("2007－12－21")).toBe("2007-12-21");
    expect(normalizeDate("2011--05-02")).toBe("2011-05-02");
    expect(normalizeDate("2006 01 01")).toBe("2006-01-01");
    // 斜杠两边带着空格、年在前的
    expect(normalizeDate("2004 / 07 / 23")).toBe("2004-07-23");
    expect(normalizeDate("2003 / 8")).toBe("2003-08");
    // 英文的写法
    expect(normalizeDate("17 October, 2000")).toBe("2000-10-17");
    expect(normalizeDate("June 8, 2004")).toBe("2004-06-08");
    expect(normalizeDate("January 1995")).toBe("1995-01");
    expect(normalizeDate("Mar.2003")).toBe("2003-03");
    // 月、日在前、年在后的
    expect(normalizeDate("10 / 2004")).toBe("2004-10");
    expect(normalizeDate("19 / 03 / 2001")).toBe("2001-03-19");
    // 日子写了 0 的当作没有日子；月的位子上是大于 12 的数、日的位子上是一个月份的，是写反了
    expect(normalizeDate("2003-06-00")).toBe("2003-06");
    expect(normalizeDate("2005-27-09")).toBe("2005-09-27");
    expect(normalizeDate("2005-13-09")).toBe("2005-09-13");
    expect(normalizeDate("2005-00")).toBe("2005");
  });

  it("月份、日子对不上的，和根本不是日期的，都不认", () => {
    expect(normalizeDate("2005年13月")).toBeNull();
    expect(normalizeDate("2005年2月30日")).toBeNull();
    // 两边都不是月份的还是不认
    expect(normalizeDate("2005-27-27")).toBeNull();
    expect(normalizeDate("17 Foo, 2000")).toBeNull();
    expect(normalizeDate("AC")).toBeNull();
    expect(normalizeDate("周杰伦")).toBeNull();
    expect(normalizeDate(null)).toBeNull();
    expect(normalizeDate("  ")).toBeNull();
  });
});

describe("流派和说明", () => {
  it("最后一段是认识的流派，照旧是流派", () => {
    expect(sortGenre(["专辑", "CD"], "流行")).toEqual({ descriptors: ["专辑", "CD"], genre: "流行" });
    expect(sortGenre(["原声"], "原声")).toEqual({ descriptors: ["原声"], genre: "原声" });
    expect(sortGenre([], "放克/灵歌/R&B")).toEqual({ descriptors: [], genre: "放克/灵歌/R&B" });
    expect(sortGenre([], "Folk 民謠")).toEqual({ descriptors: [], genre: "Folk 民謠" });
  });

  it("最后一段是专辑类型、介质、版本的说明时，这一行没有写流派：挪回说明里", () => {
    expect(sortGenre(["专辑"], "CD")).toEqual({ descriptors: ["专辑", "CD"], genre: null });
    expect(sortGenre(["单曲"], "Audio CD")).toEqual({ descriptors: ["单曲", "Audio CD"], genre: null });
    expect(sortGenre(["Explicit Lyrics"], "Import")).toEqual({ descriptors: ["Explicit Lyrics", "Import"], genre: null });
    // “原声”是流派，“电影原声”是说明
    expect(sortGenre([], "电影原声")).toEqual({ descriptors: ["电影原声"], genre: null });
    // 全角的、带编号的介质，和贴纸这类赠品
    for (const junk of ["DVD9", "CDR", "MPG", "贴纸", "ＣＤシングル（１２ｃｍ）"]) {
      expect(sortGenre(["专辑"], junk), junk).toEqual({ descriptors: ["专辑", junk], genre: null });
    }
  });

  it("什么都看不出来的文字照旧当成流派，没有流派时也交回空的说明", () => {
    expect(sortGenre(["专辑"], "某某人名")).toEqual({ descriptors: ["专辑"], genre: "某某人名" });
    expect(sortGenre(["专辑"], null)).toEqual({ descriptors: ["专辑"], genre: null });
  });
});

describe("唱片的版本层", () => {
  const album: DoubanMusic = {
    subjectId: "1406522",
    title: "范特西",
    originalTitle: null,
    artist: "周杰伦",
    releaseDate: "2001-09-14",
    descriptors: ["专辑", "CD"],
    genre: "流行",
    coverUrl: null,
    rating: null,
    votes: null,
    rank: null,
    tags: [],
  };

  it("说明里的介质换成媒体格式，发行日期写成规范的写法，形态跟着介质走", () => {
    expect(toMusicEdition(album)).toEqual({
      format: "physical",
      mediaFormat: "cd",
      releaseDate: "2001-09-14",
    });
    expect(toMusicEdition({ ...album, releaseDate: "2005年9月" })).toMatchObject({
      releaseDate: "2005-09",
    });
    expect(toMusicEdition({ ...album, releaseDate: "17 October, 2000" })).toMatchObject({
      releaseDate: "2000-10-17",
    });
  });

  it("介质和形态：黑胶、磁带、SACD、12 寸和 7 寸单曲、只写了数字的", () => {
    expect(musicMediaFormat(["专辑", "黑胶"])).toBe("lp");
    expect(musicFormat(["专辑", "黑胶"])).toBe("physical");
    expect(musicMediaFormat(["专辑", "Audio Cassette"])).toBe("cassette");
    expect(musicMediaFormat(["专辑", "Hybrid SACD"])).toBe("sacd");
    // EP 是专辑的类型，不是介质：CD 上的 EP 记 CD，黑胶上的记黑胶
    expect(musicMediaFormat(["EP", "Vinyl"])).toBe("lp");
    expect(musicMediaFormat(["EP", "CD"])).toBe("cd");
    // 12 寸的黑胶：写着单曲的才是单曲，别的是 LP（两种一样大，分不出来）
    expect(musicMediaFormat(['12" Vinyl'])).toBe("lp");
    expect(musicMediaFormat(["单曲", '12" Vinyl'])).toBe("single12");
    expect(musicMediaFormat(["单曲", "12寸黑胶"])).toBe("single12");
    expect(musicMediaFormat(["7寸单曲"])).toBe("single7");
    expect(musicMediaFormat(["single", 'Vinyl, 7"'])).toBe("single7");
    // CD 加数字下载的，买的是 CD
    expect(musicMediaFormat(["专辑", "CD", "数字(Digital)"])).toBe("cd");
    expect(musicFormat(["专辑", "CD", "数字(Digital)"])).toBe("physical");
    expect(musicMediaFormat(["单曲", "数字(Digital)"])).toBe("digital");
    expect(musicFormat(["单曲", "数字(Digital)"])).toBe("digital");
    // 只写了数字的 EP 是数字发行；什么介质都没写、只写了是 EP 的媒体格式留空（是 EP 记在作品层的专辑类型上），形态不替它选
    expect(musicMediaFormat(["EP", "数字(Digital)"])).toBe("digital");
    expect(musicFormat(["EP", "数字(Digital)"])).toBe("digital");
    expect(musicMediaFormat(["EP"])).toBeUndefined();
    expect(musicFormat(["EP"])).toBeUndefined();
    // 两张 CD 加一张 DVD 的还是 CD；模板里没有的介质（DVD）只定形态，媒体格式留空
    expect(musicMediaFormat(["专辑", "2CD+DVD"])).toBe("cd");
    expect(musicFormat(["专辑", "2CD+DVD"])).toBe("physical");
    expect(musicMediaFormat(["专辑", "DVD"])).toBeUndefined();
    expect(musicFormat(["专辑", "DVD"])).toBe("physical");
    expect(musicMediaFormat(["专辑", "Album vinyle"])).toBe("lp");
    expect(musicFormat(["专辑", "Album vinyle"])).toBe("physical");
    // 写着 MP3、MPG 的是数字发行。这两个词要整个出现：前面紧挨着别的字母的不算
    expect(musicMediaFormat(["专辑", "MP3"])).toBe("digital");
    expect(musicFormat(["专辑", "MP3"])).toBe("digital");
    expect(musicMediaFormat(["单曲", "MPG"])).toBe("digital");
    expect(musicMediaFormat(["专辑", "xmp3"])).toBeUndefined();
    expect(musicFormat(["专辑", "xmp3"])).toBeUndefined();
    // 什么都看不出是什么介质的，不写媒体格式，形态也不替它选
    expect(musicMediaFormat(["Live"])).toBeUndefined();
    expect(musicFormat(["Live"])).toBeUndefined();
  });

  it("厂牌和条形码只有条目页上才有", () => {
    expect(toMusicEdition({ ...album, label: "Sony Music", barcode: "9787799411934" })).toEqual({
      format: "physical",
      mediaFormat: "cd",
      releaseDate: "2001-09-14",
      label: "Sony Music",
      barcode: "9787799411934",
    });
  });

  it("版本层的字段和 toMusicEdition 一样；又名照页面上写的记，同标题一模一样的、只差写法的也记", () => {
    expect(toMusicRelease(album).attributes).toEqual(toMusicEdition(album));
    expect(toMusicRelease(album).raw).toMatchObject({ originalTitle: null });
    // 豆瓣上就有人把名字又写进了又名：照记，是别名不是别名留给取别名的时候去看（见 music-albums.ts 的 albumNames）
    expect(toMusicRelease({ ...album, originalTitle: "范特西" }).raw).toMatchObject({ originalTitle: "范特西" });
    // 前后的空白去掉，中间连着的空白压成一个，同页面上别的资料一样
    expect(toMusicRelease({ ...album, originalTitle: "   范特西  /  Fantasy " }).raw).toMatchObject({
      originalTitle: "范特西 / Fantasy",
    });
    expect(toMusicRelease({ ...album, originalTitle: "Fantasy" }).raw).toMatchObject({
      originalTitle: "Fantasy",
    });
  });
});

describe("按目录里存着的资料重算", () => {
  // 读过条目页的资料：每一项都是页面上明写的
  const subjectRaw = {
    title: "电影原声",
    originalTitle: "Somewhere",
    artist: "甲 / 乙",
    releaseDate: "2009-08-28",
    descriptors: ["原声", "CD"],
    genre: "Soundtrack",
    tags: ["电影原声"],
    rating: 8.5,
    votes: 1234,
    rank: null,
    subjectUrl: "https://music.douban.com/subject/42/",
    coverUrl: null,
    label: "某唱片",
    barcode: null,
    discs: 1,
    isrc: null,
    otherVersions: ["43"],
    albumId: "9",
    tracks: ["CD1：", "第一首"],
    summary: "简介",
    page: "subject",
  };

  it("从条目页上读来的照原样还原，不再按榜单那一行的规矩拆：存回去还是原来的样子", () => {
    const music = musicFromRaw("42", subjectRaw);
    expect(music).toMatchObject({
      // 带斜杠的歌手是两位，不当成切碎的日期；页面上明写的流派是 Soundtrack，不当成说明
      artist: "甲 / 乙",
      releaseDate: "2009-08-28",
      descriptors: ["原声", "CD"],
      genre: "Soundtrack",
      label: "某唱片",
      barcode: null,
      discs: 1,
      isrc: null,
      otherVersions: ["43"],
      albumId: "9",
      tracks: ["CD1：", "第一首"],
      summary: "简介",
      fromSubject: true,
    });
    expect(JSON.parse(JSON.stringify(toMusicRelease(music!).raw))).toEqual(subjectRaw);
  });

  const raw = {
    title: "范特西",
    originalTitle: null,
    artist: "周杰伦",
    releaseDate: "2001年9月14日",
    descriptors: ["专辑", "CD"],
    genre: "流行",
    tags: ["流行"],
    rating: 9.2,
    votes: 100_000,
    rank: 15,
    subjectUrl: "https://music.douban.com/subject/1406522/",
    coverUrl: null,
  };

  it("还原成当初从榜单上读到的那张唱片；套过一遍再存回去，资料还是原来的样子", () => {
    const music = musicFromRaw("1406522", raw);
    expect(music).toEqual({
      subjectId: "1406522",
      title: "范特西",
      originalTitle: null,
      artist: "周杰伦",
      releaseDate: "2001年9月14日",
      descriptors: ["专辑", "CD"],
      genre: "流行",
      coverUrl: null,
      rating: 9.2,
      votes: 100_000,
      rank: 15,
      tags: ["流行"],
      // 榜单页上读到的没有出版者和条形码，存进数据库时这两个键就没了
      label: undefined,
      barcode: undefined,
    });
    expect(toMusicRelease(music!).raw).toEqual(raw);
  });

  it("条目页上读到、页面上没写出版者的，存的是 null，也照原样留着", () => {
    const music = musicFromRaw("1406522", { ...raw, label: null, barcode: "9787799411934" });
    expect(music).toMatchObject({ label: null, barcode: "9787799411934" });
    expect(toMusicRelease(music!).raw).toMatchObject({ label: null, barcode: "9787799411934" });
  });

  it("当初没认出来的，现在认出来：留在说明里的日期、切碎的日期、括号里被切开的歌手、错当成流派的说明", () => {
    // 英文写法的日期当初不认，留在了说明里
    expect(musicFromRaw("1", { ...raw, releaseDate: null, descriptors: ["17 October, 2000", "专辑", "Audio CD"] })).toMatchObject({
      releaseDate: "17 October, 2000",
      descriptors: ["专辑", "Audio CD"],
    });
    // 已经有发行日期的以原来那个为准，说明里的日期照样拿掉
    expect(musicFromRaw("1", { ...raw, descriptors: ["2001年9月14日", "专辑", "CD"] })).toMatchObject({
      releaseDate: "2001年9月14日",
      descriptors: ["专辑", "CD"],
    });
    // 被切碎的日期
    expect(musicFromRaw("1", { ...raw, releaseDate: null, descriptors: ["10", "2004", "专辑", "CD"] })).toMatchObject({
      releaseDate: "10 / 2004",
      descriptors: ["专辑", "CD"],
    });
    // 年份被当成了整个日期，月和日留在说明里；只剩一个数字的不接，那多半是唱片数
    expect(musicFromRaw("1", { ...raw, releaseDate: "2004", descriptors: ["07", "23", "专辑", "CD"] })).toMatchObject({
      releaseDate: "2004 / 07 / 23",
      descriptors: ["专辑", "CD"],
    });
    expect(
      musicFromRaw("1", { ...raw, releaseDate: "2007", descriptors: ["3", "选集", "CD"] }),
    ).toMatchObject({ releaseDate: "2007", descriptors: ["3", "选集", "CD"] });
    // 歌手的括号没闭合：括号里的几位被切到了说明里
    expect(
      musicFromRaw("1", {
        ...raw,
        artist: "福祿壽（周俊偉",
        releaseDate: null,
        descriptors: ["金木義則", "范晓萱）", "2003", "专辑", "CD"],
      }),
    ).toMatchObject({
      artist: "福祿壽（周俊偉 / 金木義則 / 范晓萱）",
      releaseDate: "2003",
      descriptors: ["专辑", "CD"],
    });
    // 这一行没写流派，最后一段是介质，当初当成了流派
    expect(musicFromRaw("1", { ...raw, descriptors: ["专辑"], genre: "Audio CD" })).toMatchObject({
      descriptors: ["专辑", "Audio CD"],
      genre: null,
    });
  });

  it("歌手像日期、后面已经有发行日期的（乐团 1976），还是歌手", () => {
    expect(musicFromRaw("1", { ...raw, artist: "1976", releaseDate: "2000" })).toMatchObject({
      artist: "1976",
      releaseDate: "2000",
    });
  });

  it("资料里没有唱片名的重算不了", () => {
    expect(musicFromRaw("1", {})).toBeNull();
    expect(musicFromRaw("1", { title: "" })).toBeNull();
  });
});
