import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DATABASE_URL, E2E_DATA_DIR, E2E_DOUBAN_PORT } from "../playwright.config";
import { ean13, solidPng } from "./images";
import postgres from "postgres";
import { brought, login, logout, openAdd, openForm, workCard } from "./helpers";

// 贴一个豆瓣的条目链接，把书或唱片收录进公共目录。问的是一台假的豆瓣，不碰真的。
//
// 这个文件排在 scan.spec.ts 后面（文件名的先后）：被拦之后服务器两个小时之内不再去问豆瓣，
// 这里最后一个用例会把它拦下来，放在后面才不影响扫码那边的用例。

// 每次运行用不一样的编号。公共目录是留着不清的，所以条目也不能和上次的重样
const stamp = Date.now();
const run = stamp.toString(36);

const BOOK_ID = `${stamp}11`;
const BOOK_TITLE = `贴链接的书 ${run}`;
const BOOK_AUTHOR = `贴链接的作者 ${run}`;
const BOOK_ISBN = ean13(`978${String((stamp + 11) % 1_000_000_000).padStart(9, "0")}`);
// 只通过 ISBN 的链接收录的一本，和上面那本不是同一个条目
const ISBN_BOOK_ID = `${stamp}16`;
const ISBN_BOOK_TITLE = `贴 ISBN 链接的书 ${run}`;
const ISBN_BOOK_ISBN = ean13(`978${String((stamp + 26) % 1_000_000_000).padStart(9, "0")}`);
const ALBUM_ID = `${stamp}12`;
const ALBUM_TITLE = `贴链接的专辑 ${run}`;
const ALBUM_ARTIST = `贴链接的歌手 ${run}`;
const ALBUM2_ID = `${stamp}13`;
const ALBUM2_TITLE = `贴链接的第二张 ${run}`;
const GONE_ID = `${stamp}14`;
const BLOCKED_ID = `${stamp}15`;
// 早先从文件里带着一点资料导进目录、没有封面的一本，后面再贴它的链接。
// 17 留给最后一个用例：它要贴一个没见过的条目
const AGAIN_ID = `${stamp}18`;
const AGAIN_TITLE = `再贴一次的书 ${run}`;
const AGAIN_AUTHOR = `再贴一次的作者 ${run}`;
const AGAIN_ISBN = ean13(`978${String((stamp + 37) % 1_000_000_000).padStart(9, "0")}`);

const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

// 假的豆瓣收到过哪些请求
const asked: string[] = [];

// 页内跳转之后，上一个页面还会隐藏着留在文档里，所以只看看得见的那个
const visible = (page: Page) => page.locator("main").filter({ visible: true });

const searchBox = (page: Page) => page.getByRole("textbox", { name: "搜索" });
const nameBox = (page: Page) => page.getByRole("textbox", { name: "名称" });

/** 联想列表里“从豆瓣收录…”的那一行。 */
const importRow = (page: Page, noun: string) =>
  page
    .getByRole("listbox", { name: "已经录过的" })
    .getByRole("option")
    .filter({ hasText: `从豆瓣收录${noun}` })
    .filter({ visible: true });

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

// 表单顶上那句提示
const notice = (page: Page, text: string | RegExp) =>
  page.getByRole("status").filter({ hasText: text }).filter({ visible: true });

let coverServer: Server;
let douban: Server;
let coverUrl = "";

test.beforeAll(async () => {
  // 封面从本地的图片服务上拿，不访问外网
  const cover = solidPng(600, 900, [180, 90, 140]);
  coverServer = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "image/png" });
    response.end(cover);
  });
  await new Promise<void>((resolve) => coverServer.listen(0, "127.0.0.1", resolve));
  const { port } = coverServer.address() as { port: number };
  coverUrl = `http://127.0.0.1:${port}/cover.png`;

  douban = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://douban.local");
    asked.push(pathname);
    const page = (body: string) => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(body);
    };
    if (pathname === `/subject/${BOOK_ID}/`) {
      page(bookPage(BOOK_TITLE, BOOK_AUTHOR, BOOK_ISBN));
    } else if (pathname === `/subject/${ISBN_BOOK_ID}/`) {
      page(bookPage(ISBN_BOOK_TITLE, BOOK_AUTHOR, ISBN_BOOK_ISBN));
    } else if (pathname === `/isbn/${ISBN_BOOK_ISBN}/`) {
      // 按 ISBN 的链接会跳到条目页
      response.writeHead(302, { Location: `/subject/${ISBN_BOOK_ID}/` });
      response.end();
    } else if (pathname === `/music/subject/${ALBUM_ID}/`) {
      page(musicPage(ALBUM_TITLE, ALBUM_ARTIST));
    } else if (pathname === `/music/subject/${ALBUM2_ID}/`) {
      page(musicPage(ALBUM2_TITLE, ALBUM_ARTIST));
    } else if (pathname === `/subject/${AGAIN_ID}/`) {
      page(bookPage(AGAIN_TITLE, AGAIN_AUTHOR, AGAIN_ISBN));
    } else if (pathname === `/subject/${BLOCKED_ID}/`) {
      response.writeHead(403);
      response.end();
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  // 端口是定死的：环境变量要在服务器启动之前写好
  await new Promise<void>((resolve) => douban.listen(E2E_DOUBAN_PORT, "127.0.0.1", resolve));
});

test.afterAll(async () => {
  for (const server of [douban, coverServer]) {
    if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test.beforeEach(async ({ page }) => {
  await login(page);
});

test.afterEach(async ({ page }) => {
  // 页面可能已经跳走了，退出按钮不一定还在，找不到就跳过
  const logoutButton = page.getByRole("button", { name: "退出登录" });
  if (await logoutButton.isVisible().catch(() => false)) await logout(page);
});

/** 书的条目页，从真实的页面上裁下来的结构。 */
function bookPage(title: string, author: string, isbn: string) {
  return `
<html><head>
  <meta property="og:title" content="${title}">
  <meta property="og:image" content="${coverUrl}">
</head><body>
  <div id="wrapper">
    <h1><span property="v:itemreviewed">${title}</span></h1>
    <div id="mainpic">
      <a class="nbg" href="${coverUrl}"><img></a>
    </div>
    <div id="info">
      作者：${author}<br>
      出版社：贴链接出版社<br>
      出版年：2001-3<br>
      ISBN：${isbn}<br>
      装帧：精装
    </div>
    <div><strong class="ll rating_num " property="v:average"> 9.1 </strong></div>
    <div><span property="v:votes">300</span>人评价</div>
  </div>
</body></html>`;
}

/** 唱片的条目页，从真实的页面上裁下来的结构。标题没有 v:itemreviewed，信息块里一位表演者一行。 */
function musicPage(title: string, artist: string) {
  return `
<html><head>
  <meta property="og:image" content="${coverUrl}">
</head><body>
  <h1><span>${title}</span><div class="clear"></div></h1>
  <div id="mainpic">
    <a class="nbg" href="${coverUrl}"><img></a>
  </div>
  <div id="info">
    <span class="pl">表演者:</span>&nbsp;<a>${artist}</a><br/>
    <span class="pl">流派:</span>&nbsp;流行<br/>
    <span class="pl">专辑类型:</span>&nbsp;专辑<br/>
    <span class="pl">介质:</span>&nbsp;CD<br/>
    <span class="pl">发行时间:</span>&nbsp;2003-07-31<br/>
    <span class="pl">出版者:</span>&nbsp;贴链接唱片公司<br/>
    <span class="pl">条形码:</span>&nbsp;4988001234567<br/>
  </div>
  <strong class="ll rating_num " property="v:average">9.3</strong>
  <div><span property="v:votes">119496</span>人评价</div>
</body></html>`;
}

test("添加页贴书的链接：收进目录，直接进表单，顶上说一声；以后搜得到", async ({ page }) => {
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill(`https://book.douban.com/subject/${BOOK_ID}/`);
  const row = importRow(page, "这本书");
  await expect(row).toContainText("收进目录，以后搜得到");
  // 还没点之前没有去问豆瓣
  expect(asked).toEqual([]);

  await row.click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/items/new" &&
      url.searchParams.get("edition") !== null &&
      url.searchParams.get("imported") === "ok",
  );

  // 最上面是作品卡：封面、书名、作者都是现成的；顶上说一声它刚进了目录
  // 作者在卡片上有一次，带出来的那一格还有一次：认卡片上的，限定在卡片里找
  await expect(notice(page, "已经从豆瓣收录进公共目录")).toBeVisible();
  const card = workCard(page);
  await expect(card.getByText(BOOK_TITLE, { exact: true })).toBeVisible();
  await expect(card.getByText(BOOK_AUTHOR)).toBeVisible();
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
  // 只问了这一次：条目页
  expect(asked).toEqual([`/subject/${BOOK_ID}/`]);

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, BOOK_ISBN)).toBeVisible();

  // 以后在添加页按书名搜得到它（底下“新建”那一行也带着书名，所以按开头认）
  await openAdd(page);
  await searchBox(page).fill(BOOK_TITLE);
  await expect(
    page.getByRole("option", { name: new RegExp(`^${BOOK_TITLE} `) }).filter({ visible: true }),
  ).toBeVisible();
});

test("同一个链接再贴一次：目录里已经有了，不再去问豆瓣", async ({ page }) => {
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill(`https://book.douban.com/subject/${BOOK_ID}/`);
  await importRow(page, "这本书").click();
  await expect(page).toHaveURL(/\/items\/new\?.*edition=[0-9a-f-]{36}/);
  // 原来就有的，不用再说“收录了”
  await expect(visible(page).getByText(BOOK_TITLE, { exact: true })).toBeVisible();
  await expect(notice(page, "收录")).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("书的 ISBN 链接也行：跟着跳到条目页。已经按条目收录过的，按 ISBN 也认得出它在目录里", async ({
  page,
}) => {
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill(`https://book.douban.com/isbn/${ISBN_BOOK_ISBN}/`);
  await importRow(page, "这本书").click();
  await expect(page).toHaveURL(/\/items\/new\?.*edition=[0-9a-f-]{36}/);
  await expect(visible(page).getByText(ISBN_BOOK_TITLE, { exact: true })).toBeVisible();
  expect(asked).toEqual([`/isbn/${ISBN_BOOK_ISBN}/`, `/subject/${ISBN_BOOK_ID}/`]);

  // 第一本书是按条目链接收录的，条目页上带着 ISBN：贴它的 ISBN 链接也不用再问豆瓣
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill(`https://book.douban.com/isbn/${BOOK_ISBN}/`);
  await importRow(page, "这本书").click();
  await expect(page).toHaveURL(/\/items\/new\?.*edition=[0-9a-f-]{36}/);
  await expect(visible(page).getByText(BOOK_TITLE, { exact: true })).toBeVisible();
  expect(asked).toEqual([]);
});

/** 走真实的导入脚本（catalog:books -- --file），连的是测试数据库，不碰开发数据。 */
async function importBooksFromJson(rows: unknown[], flags: string[] = []) {
  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-subject-link-"));
  try {
    const file = path.join(dir, "books.json");
    await writeFile(file, JSON.stringify(rows));
    await promisify(execFile)(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/catalog-books.mts", "--file", file, ...flags],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL, DATA_DIR: E2E_DATA_DIR },
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** 目录里这个豆瓣条目现在存着的：版本上的资料、原始资料，和它挂的那个作品的热度。 */
async function storedBook(subjectId: string) {
  const sql = postgres(E2E_DATABASE_URL, { max: 1 });
  try {
    const [row] = await sql`
      select e.attributes, x.raw, w.title, w.popularity
      from external_ids x
      join editions e on e.id = x.edition_id
      join works w on w.id = e.work_id
      where x.source = 'douban' and x.external_id = ${subjectId}`;
    return row as { attributes: Record<string, unknown>; raw: Record<string, unknown>; title: string; popularity: number | null };
  } finally {
    await sql.end();
  }
}

test("封面没下到的，再贴一次链接：封面补上，版本上的资料和原始资料也换成条目页上现在的", async ({ page }) => {
  // 早先从文件里带着一点资料导进来的：出版社、出版日期是文件里的，没有读过条目页的记号，也没有封面
  await importBooksFromJson(
    [
      {
        subjectId: AGAIN_ID,
        title: AGAIN_TITLE,
        author: AGAIN_AUTHOR,
        publisher: "旧出版社",
        publishDate: "1999",
        isbn: AGAIN_ISBN,
        binding: "hardcover",
        coverUrl,
        votes: 1,
      },
    ],
    ["--no-covers"],
  );
  const before = await storedBook(AGAIN_ID);
  expect(before.attributes).toMatchObject({ publisher: "旧出版社", publishDate: "1999" });
  expect(before.raw).toMatchObject({ publisher: "旧出版社", publishDate: "1999" });
  expect(before.raw.page).toBeUndefined();

  // 目录里有它、可封面不在：贴链接时再去问一回豆瓣
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill(`https://book.douban.com/subject/${AGAIN_ID}/`);
  await importRow(page, "这本书").click();
  await expect(page).toHaveURL(/\/items\/new\?.*edition=[0-9a-f-]{36}/);
  expect(asked).toEqual([`/subject/${AGAIN_ID}/`]);
  await expect(workCard(page).locator("img")).toHaveAttribute("src", /^\/media\//);

  // 版本上的资料按条目页上现在的换：出版日期是页面上写到年月的，出版社也换了；原始资料是全的，记着读过条目页
  const after = await storedBook(AGAIN_ID);
  expect(after.attributes).toMatchObject({
    format: "physical",
    publisher: "贴链接出版社",
    publishDate: "2001-03",
    isbn: AGAIN_ISBN,
    binding: "hardcover",
  });
  expect(after.raw).toMatchObject({
    title: AGAIN_TITLE,
    author: AGAIN_AUTHOR,
    translator: null,
    publisher: "贴链接出版社",
    publishDate: "2001-03",
    isbn: AGAIN_ISBN,
    binding: "hardcover",
    rating: 9.1,
    votes: 300,
    page: "subject",
  });
  // 作品是原来那一个，标题不变，只把热度提上去
  expect(after.title).toBe(AGAIN_TITLE);
  expect(after.popularity).toBe(300);
});

test("添加页贴唱片的链接：收进目录，艺术家在作品层", async ({ page }) => {
  asked.length = 0;
  await openAdd(page);
  // 手机网页上的地址也认
  await searchBox(page).fill(`https://m.douban.com/music/subject/${ALBUM_ID}/`);
  await importRow(page, "这张唱片").click();
  await expect(page).toHaveURL(/\/items\/new\?.*edition=[0-9a-f-]{36}/);

  // 艺术家在卡片上有一次，带出来的那一格还有一次：认卡片上的，限定在卡片里找
  const card = workCard(page);
  await expect(card.getByText(ALBUM_TITLE, { exact: true })).toBeVisible();
  await expect(card.getByText(ALBUM_ARTIST)).toBeVisible();
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
  // 条目页上的介质、发行时间、出版者、条形码都记在这个版本上带出来了：同一套字段，带着值，只能看。
  // CD 是实体的，形态也是带出来的，不用自己选，也就没有可填的媒体格式
  await expect(page.getByText("用的是已经录过的版本")).toBeVisible();
  await expect(brought(page, "mediaFormat")).toContainText("CD");
  await expect(brought(page, "releaseDate")).toContainText("2003-07-31");
  await expect(brought(page, "label")).toContainText("贴链接唱片公司");
  await expect(brought(page, "format")).toContainText("实体");
  await expect(page.getByLabel("媒体格式")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "实体" })).toHaveCount(0);
  expect(asked).toEqual([`/music/subject/${ALBUM_ID}/`]);

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: ALBUM_TITLE })).toBeVisible();
  await expect(fact(page, "CD")).toBeVisible();
  await expect(fact(page, "贴链接唱片公司")).toBeVisible();
});

test("表单里贴链接：原地选好，不跳页；自由添加时自动换成它那个类别", async ({ page }) => {
  asked.length = 0;
  await openForm(page);
  await nameBox(page).fill(`https://music.douban.com/subject/${ALBUM2_ID}/`);
  await importRow(page, "这张唱片").click();

  // 还在原来的页面上，作品卡已经选好。选好了作品类别那一栏就不出了；
  // 卡上写着艺术家，说明类别已经换成唱片（书的模板上没有这个字段）
  await expect(page).toHaveURL(/\/items\/new\?box=[0-9a-f-]{36}$/);
  const main = visible(page);
  await expect(main.getByText(ALBUM2_TITLE, { exact: true })).toBeVisible();
  await expect(workCard(page).getByText(ALBUM_ARTIST)).toBeVisible();
  await expect(main.getByText("来自公共目录", { exact: false })).toBeVisible();
  await expect(main.getByRole("link", { name: "不是它？重新搜" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "类别" })).toHaveCount(0);
  expect(asked).toEqual([`/music/subject/${ALBUM2_ID}/`]);

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: ALBUM2_TITLE })).toBeVisible();
});

test("在书籍里贴了一张唱片的链接：先换成唱片的类别再选它", async ({ page }) => {
  asked.length = 0;
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(`https://music.douban.com/subject/${ALBUM2_ID}/`);
  await importRow(page, "这张唱片").click();

  // 书的模板上没有艺术家：卡上写着他，说明已经按唱片记了
  const main = visible(page);
  await expect(main.getByText(ALBUM2_TITLE, { exact: true })).toBeVisible();
  await expect(workCard(page).getByText(ALBUM_ARTIST)).toBeVisible();
  await expect(page.getByLabel("作者")).toHaveCount(0);
  // 目录里已经有了，不再去问
  expect(asked).toEqual([]);

  // 存得下来：类别和版本是配套的
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: ALBUM2_TITLE })).toBeVisible();
});

test("搜不到的时候有一行带你去豆瓣找：新标签页里打开豆瓣的搜索，关键词在这一页被选中，贴回来的链接替掉它", async ({
  page,
}) => {
  const name = `目录里没有的东西 ${run}`;
  await openAdd(page);
  await searchBox(page).fill(name);
  const hint = page.getByRole("link", { name: /目录里没有？去豆瓣找/ }).filter({ visible: true });
  await expect(hint).toBeVisible();
  // 添加页跨着类别搜，豆瓣上也不限类别
  await expect(hint).toHaveAttribute("href", `https://www.douban.com/search?${new URLSearchParams({ q: name })}`);
  await expect(hint).toHaveAttribute("target", "_blank");
  // 它不是可以选的项：列表里能选的还是只有“新建”
  await expect(page.getByRole("listbox", { name: "已经录过的" }).getByRole("option")).toHaveCount(1);

  // 真的点下去：豆瓣的搜索在新标签页里打开。请求在这里拦下来，不去碰真的豆瓣
  await page.context().route("https://www.douban.com/**", (route) => route.fulfill({ status: 200, body: "" }));
  const [popup] = await Promise.all([page.waitForEvent("popup"), hint.click()]);
  expect(popup.url()).toBe(`https://www.douban.com/search?${new URLSearchParams({ q: name })}`);
  await popup.close();
  await page.bringToFront();
  // 这一页没动：关键词还在搜索框里，而且被选中了，贴上去的链接就替掉了它
  expect(
    await searchBox(page).evaluate((input: HTMLInputElement) => ({
      value: input.value,
      focused: document.activeElement === input,
      from: input.selectionStart,
      to: input.selectionEnd,
    })),
  ).toEqual({ value: name, focused: true, from: 0, to: name.length });

  await searchBox(page).fill(`https://book.douban.com/subject/${GONE_ID}/`);
  await expect(importRow(page, "这本书")).toBeVisible();
});

test("豆瓣的地址，但不是书或唱片的条目页：说一声只认条目页，不去问它", async ({ page }) => {
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill("https://movie.douban.com/subject/1292052/");
  await expect(page.getByText("豆瓣的地址只认书和唱片的条目页。").filter({ visible: true })).toBeVisible();
  await expect(importRow(page, "")).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("条目已经不在了：说一声没找到，链接留着", async ({ page }) => {
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill(`https://book.douban.com/subject/${GONE_ID}/`);
  await importRow(page, "这本书").click();

  const list = page.getByRole("listbox", { name: "已经录过的" });
  await expect(list.getByText("豆瓣上没有这个条目了，可能已经被删掉。")).toBeVisible();
  // 没有的是不必再试的
  await expect(list.getByRole("button", { name: "再试一次" })).toHaveCount(0);
  // 链接还在输入框里
  await expect(searchBox(page)).toHaveValue(`https://book.douban.com/subject/${GONE_ID}/`);
  expect(asked).toEqual([`/subject/${GONE_ID}/`]);
});

test("豆瓣拒绝访问：说明原因；之后两个小时内不再去问（这个用例要放在最后）", async ({ page }) => {
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill(`https://book.douban.com/subject/${BLOCKED_ID}/`);
  await importRow(page, "这本书").click();
  const list = page.getByRole("listbox", { name: "已经录过的" });
  await expect(list.getByText(/豆瓣拒绝了请求/)).toBeVisible();
  await expect(list.getByText(/过几个小时再贴一次这个链接/)).toBeVisible();
  await expect(list.getByRole("button", { name: "再试一次" })).toHaveCount(0);
  expect(asked).toEqual([`/subject/${BLOCKED_ID}/`]);

  // 再贴一个没见过的条目：直接说在歇着，不去问豆瓣
  asked.length = 0;
  await openAdd(page);
  await searchBox(page).fill(`https://book.douban.com/subject/${stamp}17/`);
  await importRow(page, "这本书").click();
  await expect(list.getByText("豆瓣刚才拒绝了访问")).toBeVisible();
  expect(asked).toEqual([]);
});
