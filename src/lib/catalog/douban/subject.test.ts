import { describe, expect, it } from "vitest";
import { CATALOG_USER_AGENT } from "../user-agent.ts";
import { BOOK_ORIGIN, MUSIC_ORIGIN } from "./live.ts";
import { parseDoubanLink } from "./link.ts";
import { importByLink, type LinkImportOptions } from "./subject.ts";
import type { LiveImport } from "./live.ts";
import { CoverRefusedError } from "../store/covers.ts";
import type { ImportOutcome } from "../store/types.ts";

type ImportBook = NonNullable<LinkImportOptions["importBookImpl"]>;
type ImportMusic = NonNullable<LinkImportOptions["importMusicImpl"]>;
type EnsureCover = NonNullable<LinkImportOptions["ensureCoverImpl"]>;

// 从真实的条目页上裁下来的片段，只留了解析要用的部分。
const bookPage = `
<html><head>
  <meta property="og:image" content="https://img3.doubanio.com/view/subject/l/public/s34863232.jpg">
</head><body>
  <div id="wrapper">
    <h1><span property="v:itemreviewed">三体</span></h1>
    <div id="info">
      作者：刘慈欣<br>
      出版社：重庆出版社<br>
      出版年：2008-1<br>
      ISBN：9787536692930<br>
      装帧：平装
    </div>
  </div>
</body></html>`;

const musicPage = `
<html><head>
  <meta property="og:image" content="https://img2.doubanio.com/view/subject/m/public/s29265961.jpg">
</head><body>
  <h1><span>叶惠美</span></h1>
  <div id="info">
    <span class="pl">表演者:</span>&nbsp;<a>周杰伦</a><br/>
    <span class="pl">流派:</span>&nbsp;流行<br/>
    <span class="pl">专辑类型:</span>&nbsp;专辑<br/>
    <span class="pl">介质:</span>&nbsp;CD<br/>
    <span class="pl">发行时间:</span>&nbsp;2003-07-31<br/>
    <span class="pl">出版者:</span>&nbsp;Sony Music<br/>
    <span class="pl">条形码:</span>&nbsp;9787799411934<br/>
  </div>
  <strong class="ll rating_num " property="v:average"> 9.3 </strong>
  <div><span property="v:votes">119496</span>人评价</div>
</body></html>`;

const BOOK_URL = `${BOOK_ORIGIN}/subject/2567618/`;
const MUSIC_URL = `${MUSIC_ORIGIN}/subject/1406522/`;
const BOOK_COVER = "https://img3.doubanio.com/view/subject/l/public/s34863232.jpg";
const MUSIC_COVER = "https://img2.doubanio.com/view/subject/l/public/s29265961.jpg";

// 伪造的豆瓣：按地址应答，顺便记下收到几次请求、带了什么请求头。
// 真实的 fetch 跟着跳转之后 response.url 是最后停下的地址，这里手动写上去。
function fakeDouban(
  respond: (url: string) => { status: number; body?: string; landed?: string } | undefined,
) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: init?.headers as Record<string, string> });
    const reply = respond(url) ?? { status: 404 };
    const response = new Response(reply.body ?? "", { status: reply.status });
    if (reply.landed) Object.defineProperty(response, "url", { value: reply.landed });
    return response;
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

// 伪造的数据库连接。写目录和补封面都换成了假的，它不会被真的查
const fakeDb = {} as Parameters<typeof importByLink>[0];
const noPause = async () => {};
const notInCatalog = async () => null;

/** 记下拿到的书的假 importBook。和真的一样，不带封面时答“没有封面”。 */
function fakeImportBook(created = true) {
  const calls: Record<string, unknown>[] = [];
  const importBookImpl = (async (_db: unknown, book: Record<string, unknown>) => {
    calls.push(book);
    return { workId: "w1", editionId: "e1", coverMediaId: null, created, coverAdded: false };
  }) as unknown as ImportBook;
  return { importBookImpl, calls };
}

/** 记下拿到的唱片的假 importMusic。 */
function fakeImportMusic(created = true) {
  const calls: Record<string, unknown>[] = [];
  const importMusicImpl = (async (_db: unknown, music: Record<string, unknown>) => {
    calls.push(music);
    return { workId: "w1", editionId: "e1", coverMediaId: null, created, coverAdded: false };
  }) as unknown as ImportMusic;
  return { importMusicImpl, calls };
}

/** 记下补的是哪个版本的封面的假 ensureCover。下到了就答封面有了； refuse 时学图片服务器拒绝。 */
function fakeCover(refuse = false) {
  const calls: { editionId: unknown; url: string; referer: string | undefined }[] = [];
  const ensureCoverImpl = (async (
    _db: unknown,
    editionId: unknown,
    url: string,
    options: { coverReferer?: string },
  ) => {
    calls.push({ editionId, url, referer: options.coverReferer });
    if (refuse) throw new CoverRefusedError(`图片服务器拒绝了封面（403）：${url}`);
    return { coverMediaId: "cover1", coverAdded: true, replacedCover: false };
  }) as unknown as EnsureCover;
  return { ensureCoverImpl, calls };
}

const link = (text: string) => {
  const parsed = parseDoubanLink(text);
  if (!parsed.ok) throw new Error("测试里的链接应该认得出来");
  return parsed.link;
};

/** 找到了时的那条版本。没找到就是测试写错了。 */
const outcomeOf = (result: LiveImport) => {
  if (result.status !== "found") throw new Error("应该找到了");
  return result.outcome;
};

describe("贴一个豆瓣的条目链接，收录进公共目录", () => {
  it("书的条目页：读出来写进目录，封面另外下、挂在版本上", async () => {
    const douban = fakeDouban(() => ({ status: 200, body: bookPage, landed: BOOK_URL }));
    const importer = fakeImportBook();
    const cover = fakeCover();
    let paused = 0;

    const result = await importByLink(fakeDb, link(BOOK_URL), {
      fetchImpl: douban.fetchImpl,
      pauseMs: async () => {
        paused++;
      },
      findImportedImpl: notInCatalog,
      importBookImpl: importer.importBookImpl,
      ensureCoverImpl: cover.ensureCoverImpl,
    });

    expect(result).toMatchObject({ status: "found", coverMissing: false });
    expect(outcomeOf(result)).toMatchObject({ created: true, coverMediaId: "cover1", coverAdded: true });
    // 先等一等再发请求；请求里如实写明是哪个程序
    expect(paused).toBe(1);
    expect(douban.calls).toHaveLength(1);
    expect(douban.calls[0].url).toBe(BOOK_URL);
    expect(douban.calls[0].headers["User-Agent"]).toBe(CATALOG_USER_AGENT);
    expect(importer.calls[0]).toMatchObject({
      subjectId: "2567618",
      title: "三体",
      author: "刘慈欣",
      publisher: "重庆出版社",
      isbn: "9787536692930",
    });
    // 封面挂在版本上，带着 Referer（豆瓣的图不带它会拒绝）和同一个 fetch
    expect(cover.calls).toHaveLength(1);
    expect(cover.calls[0]).toMatchObject({ editionId: "e1", url: BOOK_COVER, referer: `${BOOK_ORIGIN}/` });
  });

  it("唱片的条目页：一个条目是一个版本，封面挂在版本上；条目页上独有的几项都读了出来", async () => {
    const douban = fakeDouban(() => ({ status: 200, body: musicPage, landed: MUSIC_URL }));
    const importer = fakeImportMusic();
    const cover = fakeCover();

    const result = await importByLink(fakeDb, link(MUSIC_URL), {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      findImportedImpl: notInCatalog,
      importMusicImpl: importer.importMusicImpl,
      ensureCoverImpl: cover.ensureCoverImpl,
    });

    expect(result).toMatchObject({ status: "found", coverMissing: false });
    expect(douban.calls[0].url).toBe(MUSIC_URL);
    // 解析出来的那一条原样交给 importMusic 写进目录（一个条目一个作品、一个版本）
    expect(importer.calls[0]).toMatchObject({
      subjectId: "1406522",
      title: "叶惠美",
      artist: "周杰伦",
      releaseDate: "2003-07-31",
      descriptors: ["专辑", "CD"],
      genre: "流行",
      label: "Sony Music",
      barcode: "9787799411934",
      votes: 119496,
      // 条目页上的中图换成大图
      coverUrl: MUSIC_COVER,
      fromSubject: true,
    });
    // 封面只挂在版本上，带着 Referer（豆瓣的图不带它会拒绝）；作品自己不存封面
    expect(cover.calls).toHaveLength(1);
    expect(cover.calls[0]).toMatchObject({ editionId: "e1", url: MUSIC_COVER, referer: `${MUSIC_ORIGIN}/` });
  });

  it("目录里已经有了、封面也在：不去问豆瓣，直接给那个版本", async () => {
    const douban = fakeDouban(() => ({ status: 200, body: bookPage, landed: BOOK_URL }));
    const importer = fakeImportBook();
    const cover = fakeCover();
    const existing: ImportOutcome = {
      workId: "w9",
      editionId: "e9",
      coverMediaId: "cover9",
      created: false,
      coverAdded: false,
    };

    const result = await importByLink(fakeDb, link(BOOK_URL), {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      findImportedImpl: async () => existing,
      importBookImpl: importer.importBookImpl,
      ensureCoverImpl: cover.ensureCoverImpl,
    });

    expect(result).toEqual({ status: "found", outcome: existing, coverMissing: false });
    expect(douban.calls).toHaveLength(0);
    expect(importer.calls).toHaveLength(0);
    expect(cover.calls).toHaveLength(0);
  });

  it("书的 ISBN 地址走按 ISBN 查书的那条路：跟着跳到条目页，用链接上的 ISBN", async () => {
    const douban = fakeDouban(() => ({ status: 200, body: bookPage, landed: BOOK_URL }));
    const importer = fakeImportBook();

    const result = await importByLink(fakeDb, link(`${BOOK_ORIGIN}/isbn/978-7-5366-9293-0/`), {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      findImportedImpl: notInCatalog,
      importBookImpl: importer.importBookImpl,
      ensureCoverImpl: fakeCover().ensureCoverImpl,
    });

    expect(result).toMatchObject({ status: "found" });
    // 链接上带着分隔符，发出去的是去掉之后的
    expect(douban.calls[0].url).toBe(`${BOOK_ORIGIN}/isbn/9787536692930/`);
    expect(importer.calls[0]).toMatchObject({ subjectId: "2567618", isbn: "9787536692930" });
  });

  it("条目已经不在了（404）：没找到，不去写目录", async () => {
    const douban = fakeDouban(() => undefined);
    const importer = fakeImportBook();
    const result = await importByLink(fakeDb, link(BOOK_URL), {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      findImportedImpl: notInCatalog,
      importBookImpl: importer.importBookImpl,
    });
    expect(result).toEqual({ status: "not_found" });
    expect(importer.calls).toHaveLength(0);
  });

  it("页面打开了，但不是条目页：当作没找到", async () => {
    const douban = fakeDouban(() => ({
      status: 200,
      body: "<html><body>一个别的东西</body></html>",
      landed: MUSIC_URL,
    }));
    const importer = fakeImportMusic();
    const result = await importByLink(fakeDb, link(MUSIC_URL), {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      findImportedImpl: notInCatalog,
      importMusicImpl: importer.importMusicImpl,
    });
    expect(result).toEqual({ status: "not_found" });
    expect(importer.calls).toHaveLength(0);
  });

  it("被拦了：带上原因停下，不去写目录", async () => {
    for (const reply of [
      { status: 403, body: "" },
      { status: 200, body: "<html>检测到异常请求，请输入验证码</html>" },
    ]) {
      const douban = fakeDouban(() => reply);
      const importer = fakeImportBook();
      const result = await importByLink(fakeDb, link(BOOK_URL), {
        fetchImpl: douban.fetchImpl,
        pauseMs: noPause,
        findImportedImpl: notInCatalog,
        importBookImpl: importer.importBookImpl,
      });
      expect(result.status, JSON.stringify(reply)).toBe("blocked");
      if (result.status === "blocked") expect(result.message).toContain("状态码");
      expect(importer.calls).toHaveLength(0);
    }
  });

  it("封面被图片服务器拒绝不算没找到：条目已经在目录里了，下次再贴会补", async () => {
    const douban = fakeDouban(() => ({ status: 200, body: musicPage, landed: MUSIC_URL }));
    const importer = fakeImportMusic();
    const cover = fakeCover(true);

    const result = await importByLink(fakeDb, link(MUSIC_URL), {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      findImportedImpl: notInCatalog,
      importMusicImpl: importer.importMusicImpl,
      ensureCoverImpl: cover.ensureCoverImpl,
    });

    expect(result).toMatchObject({ status: "found", coverMissing: true });
    expect(outcomeOf(result)).toMatchObject({ created: true, coverMediaId: null, coverAdded: false });
    expect(douban.calls.map((call) => call.url)).toEqual([MUSIC_URL]);
    expect(cover.calls).toHaveLength(1);
  });
});
