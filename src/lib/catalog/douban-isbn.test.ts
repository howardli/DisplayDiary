import { describe, expect, it } from "vitest";
import { CATALOG_USER_AGENT } from "./user-agent.ts";
import { isbnUrl, lookupBookByIsbn, type IsbnLookupOptions } from "./douban-isbn.ts";

type ImportBook = NonNullable<IsbnLookupOptions["importBookImpl"]>;

// 从真实的条目页上裁下来的片段，只留了解析要用的部分。
const subjectPage = `
<html><head>
  <meta property="og:title" content="三体">
  <meta property="og:image" content="https://img3.doubanio.com/view/subject/l/public/s34863232.jpg">
</head><body>
  <div id="wrapper">
    <h1><span property="v:itemreviewed">三体</span></h1>
    <div id="mainpic">
      <a class="nbg" href="https://img3.doubanio.com/view/subject/l/public/s34863232.jpg"><img></a>
    </div>
    <div id="info">
      作者：刘慈欣<br>
      出版社：重庆出版社<br>
      出版年：2008-1<br>
      ISBN：9787536692930<br>
      装帧：平装
    </div>
  </div>
</body></html>`;

const SUBJECT_URL = "https://book.douban.com/subject/2567618/";
const COVER_URL = "https://img3.doubanio.com/view/subject/l/public/s34863232.jpg";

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

// 伪造的数据库连接：什么查询都答“没有”。找书的过程不查库，只有写目录和找封面的那两步会碰到它
const noRows = Promise.resolve([]) as Promise<never[]>;
const query: Record<string, unknown> = {
  from: () => query,
  innerJoin: () => query,
  where: () => query,
  limit: () => noRows,
};
const fakeDb = { select: () => query } as unknown as Parameters<typeof lookupBookByIsbn>[0];

interface Call {
  book: Record<string, unknown>;
  options: Record<string, unknown>;
}

/** 记下导入时拿到的书和选项的假 importBook。outcome 里给了什么就返回什么。 */
function fakeImport(outcome: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const importBookImpl = (async (
    _db: unknown,
    book: Record<string, unknown>,
    options: Record<string, unknown>,
  ) => {
    calls.push({ book, options });
    return {
      workId: "w1",
      editionId: "e1",
      coverMediaId: "cover1",
      created: true,
      coverAdded: true,
      ...outcome,
    };
  }) as unknown as ImportBook;
  return { importBookImpl, calls };
}

const noPause = async () => {};

describe("按 ISBN 去豆瓣找书", () => {
  it("跳到条目页就解析出来，用链接上的 ISBN 导进公共目录", async () => {
    const douban = fakeDouban(() => ({ status: 200, body: subjectPage, landed: SUBJECT_URL }));
    const importer = fakeImport();
    let paused = 0;

    const result = await lookupBookByIsbn(fakeDb, "978-0-306-40615-7", {
      fetchImpl: douban.fetchImpl,
      pauseMs: async () => {
        paused++;
      },
      importBookImpl: importer.importBookImpl,
    });

    expect(result).toMatchObject({ status: "found", coverMissing: false });
    // 先等一等再发请求；请求里如实写明是哪个程序
    expect(paused).toBe(1);
    expect(douban.calls).toHaveLength(1);
    expect(douban.calls[0].url).toBe(isbnUrl("978-0-306-40615-7"));
    expect(douban.calls[0].headers["User-Agent"]).toBe(CATALOG_USER_AGENT);
    // 链接上的 ISBN 是 13 位的写法，比条目页上写的更可靠
    expect(importer.calls[0].book).toMatchObject({
      subjectId: "2567618",
      title: "三体",
      author: "刘慈欣",
      publisher: "重庆出版社",
      publishDate: "2008-01",
      isbn: "9780306406157",
    });
    // 封面另外下，所以先不带封面；带上了 Referer，豆瓣的图不带它会拒绝
    expect(importer.calls[0].options).toMatchObject({ skipCover: true });
  });

  it("豆瓣没有这本书（404）就是没找到，不去写目录", async () => {
    const douban = fakeDouban(() => undefined);
    const importer = fakeImport();
    const result = await lookupBookByIsbn(fakeDb, "9780306406157", {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      importBookImpl: importer.importBookImpl,
    });
    expect(result).toEqual({ status: "not_found" });
    expect(importer.calls).toHaveLength(0);
  });

  it("被带到登录页就是被拦了，带上状态码和最后停下的地址", async () => {
    const douban = fakeDouban(() => ({
      status: 200,
      body: "<html>登录</html>",
      landed: "https://accounts.douban.com/passport/login?redir=https%3A%2F%2Fbook.douban.com",
    }));
    const importer = fakeImport();
    const result = await lookupBookByIsbn(fakeDb, "9780306406157", {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      importBookImpl: importer.importBookImpl,
    });
    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.message).toContain("状态码 200");
      expect(result.message).toContain("accounts.douban.com");
    }
    expect(importer.calls).toHaveLength(0);
  });

  it("状态码不对、页面上出现“异常请求”，都算被拦", async () => {
    for (const reply of [
      { status: 403, body: "" },
      { status: 418, body: "" },
      { status: 200, body: "<html>检测到异常请求，请输入验证码</html>" },
    ]) {
      const douban = fakeDouban(() => reply);
      const result = await lookupBookByIsbn(fakeDb, "9780306406157", {
        fetchImpl: douban.fetchImpl,
        pauseMs: noPause,
        importBookImpl: fakeImport().importBookImpl,
      });
      expect(result.status, JSON.stringify(reply)).toBe("blocked");
    }
  });

  it("停下的不是条目页，比如搜索页，当作没找到", async () => {
    const douban = fakeDouban(() => ({
      status: 200,
      body: subjectPage,
      landed: "https://search.douban.com/book/subject_search?search_text=9780306406157",
    }));
    const importer = fakeImport();
    const result = await lookupBookByIsbn(fakeDb, "9780306406157", {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      importBookImpl: importer.importBookImpl,
    });
    expect(result).toEqual({ status: "not_found" });
    expect(importer.calls).toHaveLength(0);
  });

  it("封面被图片服务器拒绝不算没找到：书已经在目录里了", async () => {
    const douban = fakeDouban((url) =>
      url.startsWith("https://book.douban.com/")
        ? { status: 200, body: subjectPage, landed: SUBJECT_URL }
        : { status: 403 },
    );
    const importer = fakeImport({ coverMediaId: null, coverAdded: false });

    const result = await lookupBookByIsbn(fakeDb, "9780306406157", {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      importBookImpl: importer.importBookImpl,
      coverReferer: "https://book.douban.com/",
    });

    expect(result).toMatchObject({ status: "found", coverMissing: true });
    // 两次请求：一次页面，一次封面。封面也带着 Referer
    expect(douban.calls.map((call) => call.url)).toEqual([
      isbnUrl("9780306406157"),
      COVER_URL,
    ]);
    expect(douban.calls[1].headers["Referer"]).toBe("https://book.douban.com/");
  });

  it("说了不要封面就不去下", async () => {
    const douban = fakeDouban(() => ({ status: 200, body: subjectPage, landed: SUBJECT_URL }));
    const result = await lookupBookByIsbn(fakeDb, "9780306406157", {
      fetchImpl: douban.fetchImpl,
      pauseMs: noPause,
      importBookImpl: fakeImport({ coverMediaId: null }).importBookImpl,
      skipCover: true,
    });
    expect(result).toMatchObject({ status: "found", coverMissing: true });
    expect(douban.calls).toHaveLength(1);
  });
});
