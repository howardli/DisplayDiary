import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DOUBAN_PORT } from "../playwright.config";
import { ean13, solidPng } from "./images";
import { login, logout, open, openDetails, openForm, workCard } from "./helpers";

// 目录里新收录了一样东西以后，各空间自己录的同一样东西并过去（见 src/lib/catalog/adopt.ts）：
// 用它的藏品换成目录里的版本，标题换成目录里那样东西的名字，自己录的那份删掉。
// 问的是一台假的豆瓣，不碰真的。这个文件排在 scan.spec.ts、subject-link.spec.ts 前面（文件名的先后），
// 那两个最后会把豆瓣“拦下来”，放在后面才不影响这里。

// 每次运行用不一样的编号：公共目录是留着不清的
const stamp = Date.now();
const run = stamp.toString(36);
// 目录里的写法。手填的那次只差一个连字符
const CATALOG_TITLE = `认亲的书 ${run}`;
const OWN_TITLE = `认亲的书-${run}`;
const AUTHOR = `认亲的作者 ${run}`;
const ISBN = ean13(`978${String((stamp + 41) % 1_000_000_000).padStart(9, "0")}`);
const SUBJECT_ID = `${stamp}31`;

const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

// 页内跳转之后，上一个页面还会隐藏着留在文档里，所以只看看得见的那个
const visible = (page: Page) => page.locator("main").filter({ visible: true });

let coverServer: Server;
let douban: Server;

test.beforeAll(async () => {
  // 封面从本地的图片服务上拿，不访问外网
  const cover = solidPng(600, 900, [90, 140, 180]);
  coverServer = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "image/png" });
    response.end(cover);
  });
  await new Promise<void>((resolve) => coverServer.listen(0, "127.0.0.1", resolve));
  const { port } = coverServer.address() as { port: number };
  const coverUrl = `http://127.0.0.1:${port}/cover.png`;

  douban = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://douban.local");
    if (pathname !== `/subject/${SUBJECT_ID}/`) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(bookPage(coverUrl));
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

/** 书的条目页，从真实的页面上裁下来的结构（同 subject-link.spec.ts）。 */
function bookPage(coverUrl: string) {
  return `
<html><head>
  <meta property="og:title" content="${CATALOG_TITLE}">
  <meta property="og:image" content="${coverUrl}">
</head><body>
  <div id="wrapper">
    <h1><span property="v:itemreviewed">${CATALOG_TITLE}</span></h1>
    <div id="mainpic">
      <a class="nbg" href="${coverUrl}"><img></a>
    </div>
    <div id="info">
      作者：${AUTHOR}<br>
      出版社：认亲出版社<br>
      出版年：2001-3<br>
      ISBN：${ISBN}<br>
      装帧：精装
    </div>
    <div><strong class="ll rating_num " property="v:average"> 9.1 </strong></div>
    <div><span property="v:votes">300</span>人评价</div>
  </div>
</body></html>`;
}

test("目录收录了一本书，自己先录过的那本并过去：藏品换成目录里的版本，标题跟着目录走", async ({ page }) => {
  // 目录里还没有这本书：手填录一本。写法和目录里的只差一个连字符，ISBN 记在版本上
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(OWN_TITLE);
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await page.getByLabel("ISBN").fill(ISBN);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const ownUrl = page.url();

  // 详情页上写着这是自己录的、版本是自己填的
  await expect(page.getByRole("heading", { level: 1, name: OWN_TITLE })).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的，不在目录里")).toBeVisible();
  await expect(page.getByText("版本资料是你自己填的")).toBeVisible();

  // 再录一件，贴它的条目链接：收进目录的时候顺手认亲
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(`https://book.douban.com/subject/${SUBJECT_ID}/`);
  const row = page
    .getByRole("listbox", { name: "已经录过的" })
    .getByRole("option")
    .filter({ hasText: "从豆瓣收录这本书" })
    .filter({ visible: true });
  await row.click();
  // 在表单里贴的链接，收好了原地就选上目录里的那个版本，不跳页：东西和版本都是目录里的
  const card = workCard(page);
  await expect(card.getByText(CATALOG_TITLE, { exact: true })).toBeVisible();
  await expect(card.getByText("目录里的东西", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);

  // 联想里这样东西只有一行：两件藏品都在目录里的那个版本上，没有另立一个自己录的
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(CATALOG_TITLE);
  const options = page.getByRole("listbox", { name: "已经录过的" }).getByRole("option");
  await expect(options.filter({ hasText: "2 个藏品" })).toHaveCount(1);
  await expect(options.filter({ hasText: "自己录的" })).toHaveCount(0);

  // 先录的那一件：挂在目录里的版本上，标题换成了目录里的写法，目录里的资料跟着来了
  const path = new URL(ownUrl).pathname;
  await open(page, path);
  await expect(page.getByRole("heading", { level: 1, name: CATALOG_TITLE, exact: true })).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的")).toHaveCount(0);
  await expect(page.getByText("版本资料是你自己填的")).toHaveCount(0);
  await expect(fact(page, ISBN)).toBeVisible();
  await expect(fact(page, "认亲出版社")).toBeVisible();

  // 东西是目录里的了：编辑页上标题只能看
  await open(page, `${path}/edit`);
  await expect(page.getByLabel("标题")).toHaveAttribute("readonly", "");
  await expect(visible(page).getByText("来自公共目录", { exact: false })).toBeVisible();
});
