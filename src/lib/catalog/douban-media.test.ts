import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../categories/registry.ts";
import { parseLayer } from "../categories/validation.ts";
import {
  isClassic,
  mergeMusic,
  parseMovieListPage,
  parseMusicListPage,
  splitMusicInfo,
  splitCredits,
  splitTitle,
  toLargePoster,
  toMovieWork,
  toMusicWork,
  type DoubanMusic,
} from "./douban-media.ts";

// 从真实的榜单页上裁下来的片段，只留了解析要用的部分。

const movieRow = (
  id: string,
  rank: number,
  titles: string[],
  credits: string,
  meta: string,
  rating: string,
  votes: string,
  quote: string,
) => `
<li>
  <div class="item">
    <div class="pic">
      <em>${rank}</em>
      <a href="https://movie.douban.com/subject/${id}/">
        <img width="100" alt="" src="https://img3.doubanio.com/view/photo/s_ratio_poster/public/p${id}.jpg">
      </a>
    </div>
    <div class="info">
      <div class="hd">
        <a href="https://movie.douban.com/subject/${id}/">
          ${titles
            .map(
              (title, index) =>
                `<span class="title">${index === 0 ? title : `&nbsp;/&nbsp;${title}`}</span>`,
            )
            .join("\n")}
          <span class="other">&nbsp;/&nbsp;月黑高飞(港)  /  刺激1995(台)</span>
        </a>
        <span class="playable">[可播放]</span>
      </div>
      <div class="bd">
        <p>
          ${credits}<br>
          ${meta}
        </p>
        <div>
          <span class="rating5-t"></span>
          <span class="rating_num" property="v:average">${rating}</span>
          <span property="v:best" content="10.0"></span>
          <span>${votes}人评价</span>
        </div>
        <p class="quote">
          <span>${quote}</span>
        </p>
      </div>
    </div>
  </div>
</li>`;

const shawshank = movieRow(
  "1292052",
  1,
  ["肖申克的救赎", "The Shawshank Redemption"],
  "导演: 弗兰克·德拉邦特 Frank Darabont&nbsp;&nbsp;&nbsp;主演: 蒂姆·罗宾斯 Tim Robbins /...",
  "1994&nbsp;/&nbsp;美国&nbsp;/&nbsp;犯罪 剧情",
  "9.7",
  "3368632",
  "希望让人自由。",
);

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

describe("解析电影榜单页", () => {
  it("每一部都能读出编号、标题、原名、导演、主演、年份、国家、类型、海报、评分、评价人数、名次和一句话", () => {
    expect(parseMovieListPage(shawshank)).toEqual([
      {
        subjectId: "1292052",
        title: "肖申克的救赎",
        originalTitle: "The Shawshank Redemption",
        director: "弗兰克·德拉邦特 Frank Darabont",
        cast: "蒂姆·罗宾斯 Tim Robbins",
        year: 1994,
        countries: ["美国"],
        genres: ["犯罪", "剧情"],
        coverUrl:
          "https://img3.doubanio.com/view/photo/l_ratio_poster/public/p1292052.jpg",
        rating: 9.7,
        votes: 3368632,
        rank: 1,
        quote: "希望让人自由。",
      },
    ]);
  });

  it("多位导演合成一个字段，放不下被截断的主演不要", () => {
    const html = movieRow(
      "25662329",
      14,
      ["疯狂动物城", "Zootopia"],
      "导演: 拜伦·霍华德 Byron Howard / 瑞奇·摩尔 Rich Moore&nbsp;&nbsp;&nbsp;主演: 金妮弗·...",
      "2016&nbsp;/&nbsp;美国&nbsp;/&nbsp;喜剧 动画 冒险",
      "9.3",
      "2372515",
      "迪士尼给我们营造的乌托邦就是这样。",
    );

    expect(parseMovieListPage(html)[0]).toMatchObject({
      director: "拜伦·霍华德 Byron Howard、瑞奇·摩尔 Rich Moore",
      cast: null,
      countries: ["美国"],
      genres: ["喜剧", "动画", "冒险"],
    });
  });

  it("没有外文名时原名是空的，一个国家以上的分开记", () => {
    const html = movieRow(
      "1291546",
      2,
      ["霸王别姬"],
      "导演: 陈凯歌 Kaige Chen&nbsp;&nbsp;&nbsp;主演: 张国荣 Leslie Cheung / 张丰毅 Fengyi Zha...",
      "1993&nbsp;/&nbsp;中国大陆 中国香港&nbsp;/&nbsp;剧情 爱情 同性",
      "9.6",
      "2468556",
      "风华绝代。",
    );

    expect(parseMovieListPage(html)[0]).toMatchObject({
      originalTitle: null,
      cast: "张国荣 Leslie Cheung",
      countries: ["中国大陆", "中国香港"],
    });
  });

  it("主演整行都被截掉时，主演是空的", () => {
    expect(splitCredits("导演: 李·昂克里奇 Lee Unkrich 主演: ...")).toEqual({
      director: "李·昂克里奇 Lee Unkrich",
      cast: null,
    });
  });

  it("页面被拦截或什么都没有时返回空数组", () => {
    expect(parseMovieListPage("<html><body>检测到有异常请求</body></html>")).toEqual([]);
  });

  it("榜单上的小海报换成大海报的地址", () => {
    expect(toLargePoster("https://img3.doubanio.com/view/photo/s_ratio_poster/public/p1.jpg")).toBe(
      "https://img3.doubanio.com/view/photo/l_ratio_poster/public/p1.jpg",
    );
    expect(toLargePoster(null)).toBeNull();
    expect(toLargePoster("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
  });
});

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

describe("映射成类别字段", () => {
  const [movie] = parseMovieListPage(shawshank);

  it("一部电影映射成电影类别的作品，排名和评分放在 raw 里", () => {
    const work = toMovieWork(movie);

    expect(work).toMatchObject({
      category: "movie",
      title: "肖申克的救赎",
      source: "douban-movie",
      externalId: "1292052",
      popularity: 3368632,
      raw: { rank: 1, rating: 9.7, quote: "希望让人自由。" },
    });
    expect(work.attributes).toEqual({
      director: "弗兰克·德拉邦特 Frank Darabont",
      cast: "蒂姆·罗宾斯 Tim Robbins",
      originalTitle: "The Shawshank Redemption",
      releaseYear: 1994,
      country: "美国",
      genre: "犯罪、剧情",
    });
    expect(parseLayer(work.attributes, CATEGORIES.movie, "work")).toEqual({
      ok: true,
      value: expect.objectContaining({ releaseYear: 1994 }),
    });
  });

  it("一张唱片映射成唱片类别的作品，艺术家在作品层", () => {
    const [top, tag] = parseMusicListPage(hebe).concat(
      parseMusicListPage(omnipotent, { tag: "摇滚" }),
    );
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
    const work = toMovieWork({ ...movie, director: null, cast: null, originalTitle: null });

    expect(work.attributes).toEqual({
      releaseYear: 1994,
      country: "美国",
      genre: "犯罪、剧情",
    });
    const [album] = parseMusicListPage(fantasy);
    expect(toMusicWork({ ...album, artist: null }).attributes).toEqual({});
  });

  it("从片单重跑时，旧资料里的名次和一句话留得下来", () => {
    const fromTop250 = toMovieWork({ ...movie, rank: 1, quote: "希望让人自由。" });
    const fromDoulist = toMovieWork({ ...movie, rank: null, quote: null });

    expect(fromDoulist.mergeRaw?.(fromTop250.raw)).toMatchObject({
      rank: 1,
      quote: "希望让人自由。",
    });
  });
});

describe("片单上的片名", () => {
  it("中文名后面连着的原名拆得开：西文、日文、繁体各认各的", () => {
    expect(splitTitle("肖申克的救赎 The Shawshank Redemption")).toEqual({
      title: "肖申克的救赎",
      originalTitle: "The Shawshank Redemption",
    });
    expect(splitTitle("2001太空漫游 2001: A Space Odyssey")).toEqual({
      title: "2001太空漫游",
      originalTitle: "2001: A Space Odyssey",
    });
    expect(splitTitle("千与千寻 千と千尋の神隠し")).toEqual({
      title: "千与千寻",
      originalTitle: "千と千尋の神隠し",
    });
    expect(splitTitle("无间道 無間道")).toEqual({ title: "无间道", originalTitle: "無間道" });
    expect(splitTitle("细路祥 細路祥")).toEqual({ title: "细路祥", originalTitle: "細路祥" });
  });

  it("原名不是西文的也拆得开，比如波斯文、俄文", () => {
    expect(splitTitle("一次别离 جدایی نادر از سیمین")).toEqual({
      title: "一次别离",
      originalTitle: "جدایی نادر از سیمین",
    });
    expect(splitTitle("办公室的故事 Служебный Роман")).toEqual({
      title: "办公室的故事",
      originalTitle: "Служебный Роман",
    });
  });

  it("没有原名的、原名和中文一模一样的，只留中文名", () => {
    expect(splitTitle("背靠背，脸对脸")).toEqual({ title: "背靠背，脸对脸", originalTitle: null });
    expect(splitTitle("让子弹飞 让子弹飞")).toEqual({ title: "让子弹飞", originalTitle: null });
  });

  it("简体的书名片名不会被当成原名拆开", () => {
    expect(splitTitle("夏洛特烦恼")).toEqual({ title: "夏洛特烦恼", originalTitle: null });
    expect(splitTitle("一个都不能少 少了一个都不行")).toEqual({
      title: "一个都不能少 少了一个都不行",
      originalTitle: null,
    });
  });
});
