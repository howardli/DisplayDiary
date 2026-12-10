import { createServer } from "node:http";
import { expect, test, type Page } from "./test";
import { E2E_DOUBAN_PORT } from "../playwright.config";
import { ean13, solidPng } from "./images";
import {
  bookPage,
  fact,
  imageServer,
  listen,
  open,
  openDetails,
  openForm,
  visibleMain,
  workCard,
  type LocalServer,
} from "./helpers";

// 目录里新收录了一样东西，各空间自己录的同一样东西并不跟着并：目录只写它自己的东西。
// 自己录的那一件的详情页上提示可能就是目录里的那一样，点了“并过去”才并（见 src/lib/items/mutations.ts 的 mergeOwnThing）：
// 用它的藏品换成目录里的版本，标题换成目录里那样东西的名字，自己录的那份删掉。
// 问的是一台假的豆瓣，不碰真的。这个文件排在 subject-link.spec.ts 前面（文件名的先后），
// 那个最后会把豆瓣“拦下来”，放在后面才不影响这里。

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

let coverServer: LocalServer;
let douban: LocalServer;

test.beforeAll(async () => {
  // 封面从本地的图片服务上拿，不访问外网
  coverServer = await imageServer(solidPng(600, 900, [90, 140, 180]));

  douban = await listen(
    createServer((request, response) => {
      const { pathname } = new URL(request.url ?? "/", "http://douban.local");
      if (pathname !== `/subject/${SUBJECT_ID}/`) {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(
        bookPage({
          title: CATALOG_TITLE,
          author: AUTHOR,
          isbn: ISBN,
          publisher: "认亲出版社",
          coverUrl: `${coverServer.base}/cover.png`,
        }),
      );
    }),
    // 端口是定死的：环境变量要在服务器启动之前写好
    E2E_DOUBAN_PORT,
  );
});

test.afterAll(async () => {
  for (const server of [douban, coverServer]) await server?.close();
});

// 详情页上“可能就是已经有的东西”那一块提示
const offer = (page: Page) => page.locator('section[aria-label="可能是已经有的东西"]');

test("目录收录了一本书，自己先录的那本不跟着动；详情页上点了“并过去”，才换成目录里的版本、标题跟着目录走", async ({
  page,
}) => {
  // 目录里还没有这本书：手填录一本。写法和目录里的只差一个连字符，ISBN 记在版本上。
  // 书一开头只出标题：点联想底下的“新建”，字段才出来
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(OWN_TITLE);
  await page
    .getByRole("listbox", { name: "已经录过的" })
    .getByRole("option", { name: new RegExp(`^新建《${OWN_TITLE}》`) })
    .click();
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await page.getByLabel("ISBN").fill(ISBN);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const ownUrl = page.url();

  // 详情页上写着这是自己录的、版本是自己填的。目录里还没有它：不出提示
  await expect(page.getByRole("heading", { level: 1, name: OWN_TITLE })).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的，不在目录里")).toBeVisible();
  await expect(page.getByText("版本资料是你自己填的")).toBeVisible();
  await expect(offer(page)).toHaveCount(0);

  // 再录一件，贴它的条目链接，把它收进目录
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
  await expect(card.getByText("来自公共目录", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);

  // 目录收录了，自己先录的那一本不跟着动：还是自己录的、自己填的版本
  const path = new URL(ownUrl).pathname;
  await open(page, path);
  await expect(page.getByRole("heading", { level: 1, name: OWN_TITLE, exact: true })).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的，不在目录里")).toBeVisible();
  await expect(page.getByText("版本资料是你自己填的")).toBeVisible();
  // 详情页上提示：可能就是目录里的那一样，ISBN 一样，带着作者和出版社
  await expect(offer(page)).toBeVisible();
  await expect(offer(page)).toContainText("目录里的");
  await expect(offer(page)).toContainText(`《${CATALOG_TITLE}》`);
  await expect(offer(page)).toContainText("ISBN 一样");
  await expect(offer(page)).toContainText(AUTHOR);
  await expect(offer(page)).toContainText("认亲出版社");

  // 点了“并过去”：藏品换成目录里的版本，目录里的资料跟着来了
  await offer(page).getByRole("button", { name: "并过去" }).click();
  await expect(page.getByText("并过去了", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: CATALOG_TITLE, exact: true })).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的")).toHaveCount(0);
  await expect(page.getByText("版本资料是你自己填的")).toHaveCount(0);
  await expect(fact(page, ISBN)).toBeVisible();
  await expect(fact(page, "认亲出版社")).toBeVisible();
  await expect(page.getByText("还有 1 个藏品用的是同一个版本", { exact: false })).toBeVisible();
  await expect(offer(page)).toHaveCount(0);

  // 联想里这样东西只有一行：两件藏品都在目录里的那个版本上，自己录的那份没有了
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(CATALOG_TITLE);
  const options = page.getByRole("listbox", { name: "已经录过的" }).getByRole("option");
  await expect(options.filter({ hasText: "2 个藏品" })).toHaveCount(1);
  await expect(options.filter({ hasText: "自己录的" })).toHaveCount(0);

  // 东西是目录里的了：编辑页上标题是作品卡上的一行字，没有能改它的地方
  await open(page, `${path}/edit`);
  await expect(visibleMain(page).getByLabel("标题")).toHaveCount(0);
  await expect(workCard(page).getByText(CATALOG_TITLE, { exact: true })).toBeVisible();
  await expect(visibleMain(page).getByText("来自公共目录", { exact: false })).toBeVisible();
});
