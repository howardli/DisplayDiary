import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DATABASE_URL, E2E_DOUBAN_PORT } from "../playwright.config";
import { barcodeImage, ean13, solidPng } from "./images";
import { login, logout, open, openScan, sharedBox, workCard } from "./helpers";

// 每次运行用不一样的号码，这样反复跑也不会和上次的数据混在一起。
// 公共目录是留着不清的，所以 ISBN 也要每次都不一样。
const stamp = Date.now();
const run = stamp.toString(36);
const serial = stamp % 1_000_000_000;
/** 每次运行都不一样的 13 位 ISBN。n 用来在同一次运行里区分几本不同的书。 */
const isbnFor = (n: number) =>
  ean13(`978${String((serial + n) % 1_000_000_000).padStart(9, "0")}`);

// 用导入脚本放进目录的书。存的是 10 位的 ISBN，扫到的却是 13 位，两种写法要认成同一本
const CATALOG_ISBN = isbnFor(0);
const CATALOG_TITLE = `扫码目录书 ${run}`;
const CATALOG_AUTHOR = `扫码目录作者 ${run}`;
// 目录里没有、要去问豆瓣的几本
const FOUND_ISBN = isbnFor(1);
const FOUND_TITLE = `扫码找到的书 ${run}`;
const FOUND_AUTHOR = `扫码找到的作者 ${run}`;
const MISSING_ISBN = isbnFor(2);
const BLOCKED_ISBN = isbnFor(3);
const AFTER_ISBN = isbnFor(4);
// 一张唱片的条码，不是 ISBN
const DISC = ean13("498800123456");
const DISC_TITLE = `扫码唱片 ${run}`;

const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

// 假的豆瓣收到过哪些请求
const asked: string[] = [];

/** 13 位的 ISBN 转成 10 位的写法。 */
function isbn10(isbn13: string): string {
  const core = isbn13.slice(3, 12);
  const sum = core
    .split("")
    .reduce((total, digit, index) => total + Number(digit) * (10 - index), 0);
  const check = (11 - (sum % 11)) % 11;
  return core + (check === 10 ? "X" : String(check));
}

/** 从真实的条目页上裁下来的结构，只留了解析要用的部分。 */
function subjectPage(title: string, author: string, isbn: string, coverUrl: string) {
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
      出版社：扫码出版社<br>
      出版年：2001-3<br>
      ISBN：${isbn}<br>
      装帧：精装
    </div>
    <div><strong class="ll rating_num " property="v:average"> 9.1 </strong></div>
    <div><span property="v:votes">300</span>人评价</div>
  </div>
</body></html>`;
}

// 页内跳转之后，上一个页面还会隐藏着留在文档里，所以只看看得见的那个
const visible = (page: Page) => page.locator("main").filter({ visible: true });

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

// 表单顶上那句提示
const notice = (page: Page, text: string | RegExp) =>
  page.getByRole("status").filter({ hasText: text }).filter({ visible: true });

/** 在扫码页把号码输进去查。 */
async function typeCode(page: Page, code: string) {
  await openScan(page);
  await page.getByRole("button", { name: "手输号码" }).click();
  await page.getByLabel("条码下面那一串号码").fill(code);
  await page.getByRole("button", { name: "查一下", exact: true }).click();
}

let coverServer: Server;
let douban: Server;

test.beforeAll(async () => {
  // 封面从本地的图片服务上拿，不访问外网
  const cover = solidPng(600, 900, [60, 140, 100]);
  coverServer = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "image/png" });
    response.end(cover);
  });
  await new Promise<void>((resolve) => coverServer.listen(0, "127.0.0.1", resolve));
  const { port } = coverServer.address() as { port: number };
  const coverUrl = `http://127.0.0.1:${port}/cover.png`;

  // 假的豆瓣。测试服务器启动时就被告知去这里找书，不碰真的豆瓣。
  // 端口是定死的：环境变量要在服务器启动之前写好
  douban = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://douban.local");
    asked.push(pathname);
    if (pathname === `/isbn/${FOUND_ISBN}/`) {
      // 跳到条目页。条目页上写的是 10 位的 ISBN，比扫到的旧
      response.writeHead(302, { Location: `/subject/${stamp}7/` });
      response.end();
    } else if (pathname === `/subject/${stamp}7/`) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(subjectPage(FOUND_TITLE, FOUND_AUTHOR, isbn10(FOUND_ISBN), coverUrl));
    } else if (pathname === `/isbn/${BLOCKED_ISBN}/`) {
      response.writeHead(403);
      response.end();
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise<void>((resolve) => douban.listen(E2E_DOUBAN_PORT, "127.0.0.1", resolve));

  // 目录里的书走真实的导入脚本
  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-scan-"));
  try {
    const file = path.join(dir, "books.json");
    await writeFile(
      file,
      JSON.stringify([
        {
          subjectId: `${stamp}5`,
          title: CATALOG_TITLE,
          author: CATALOG_AUTHOR,
          publisher: "扫码出版社",
          publishDate: "2001",
          isbn: isbn10(CATALOG_ISBN),
          binding: "hardcover",
          coverUrl,
          votes: 12,
        },
      ]),
    );
    await promisify(execFile)(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/catalog-books.mts", "--file", file],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL, DATA_DIR: "data-test/media" },
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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
  // 扫码页是全屏的，盖住了表头上的“退出登录”。先离开它再退出
  if (page.url().includes("/add/scan")) await open(page, "/");
  // 页面可能已经跳走了，退出按钮不一定还在，找不到就跳过
  const logoutButton = page.getByRole("button", { name: "退出登录" });
  if (await logoutButton.isVisible().catch(() => false)) await logout(page);
});

test("解码程序从自己这里给，不用登录也能拿到", async ({ page }) => {
  const response = await page.request.get("/api/wasm/zxing-reader?v=test");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/wasm");
  expect(response.headers()["cache-control"]).toContain("immutable");
  // 就是解码库带的那一个文件
  const body = await response.body();
  const size = statSync("node_modules/zxing-wasm/dist/reader/zxing_reader.wasm").size;
  expect(body.length).toBe(size);
  // 文件的头四个字节是 \0asm
  expect([...body.subarray(0, 4)]).toEqual([0x00, 0x61, 0x73, 0x6d]);
});

test("没有摄像头时说明原因，还能拍一张来认、从图片里认，或者手输", async ({ page }) => {
  await openScan(page);
  await expect(page.getByText("扫码", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "返回" })).toHaveAttribute("href", /^\/add/);
  // 无头浏览器没有摄像头：不会一直卡在“正在打开”
  await expect(page.getByText(/正在打开摄像头/)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByRole("button", { name: "手输号码" })).toBeVisible();
  await expect(page.getByRole("button", { name: /从图片里认/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "再试一次", exact: true })).toBeVisible();
});

test("目录里有的书，输 ISBN 就对上了；10 位和 13 位两种写法都认", async ({ page }) => {
  await typeCode(page, CATALOG_ISBN);
  await expect(page).toHaveURL(new RegExp(`/items/new\\?entry=scan&barcode=${CATALOG_ISBN}`));

  // 最上面是作品卡：目录里的封面、书名、作者，都不用再填
  const main = visible(page);
  // 作者在卡片上有一次，带出来的那一格还有一次：认卡片上的，限定在卡片里找
  await expect(main.getByText(CATALOG_TITLE, { exact: true })).toBeVisible();
  await expect(workCard(page).getByText(CATALOG_AUTHOR)).toBeVisible();
  await expect(workCard(page).locator("img")).toHaveAttribute("src", /^\/media\//);
  await expect(page.getByLabel("作者")).toHaveCount(0);
  await page.getByLabel("备注", { exact: true }).fill("书房 G 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, CATALOG_AUTHOR)).toBeVisible();

  // 用 10 位的写法再输一次：还是这本书，并且提醒已经录过一份
  await typeCode(page, isbn10(CATALOG_ISBN));
  await expect(page.getByText(CATALOG_TITLE, { exact: true }).first()).toBeVisible();
  await expect(visible(page).getByText(/你已经录过 1 份这个版本/)).toBeVisible();
});

test("从一张条形码的图片里认出来；没查到的先记在唱片上，再扫就认得", async ({ page }) => {
  await openScan(page);
  // 第二个输入框是“从图片里认”用的（第一个是手机上直接调摄像头的）
  await page.locator("input[type=file]").nth(1).setInputFiles(barcodeImage(DISC));
  await expect(page).toHaveURL(new RegExp(`/items/new\\?entry=scan&barcode=${DISC}`));

  // 没查到：说一声，从自由添加开始，条码先记在藏品的“条码”一栏。
  // 它是选填的，收在“更多信息”里；已经填上了，所以那一栏自己就摊开着
  await expect(notice(page, "没查到这个条码")).toBeVisible();
  await expect(page.getByLabel("条码", { exact: true })).toHaveValue(DISC);

  // 选了唱片，条码挪进版本的“条码”一栏
  await page.getByRole("radio", { name: "唱片" }).click();
  await expect(page.getByLabel("条码", { exact: true })).toHaveValue(DISC);
  await page.getByLabel("标题").fill(DISC_TITLE);
  await page.getByLabel("艺术家").fill("某人");
  await page.getByLabel("媒体格式").selectOption("cd");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, DISC)).toBeVisible();

  // 再输一次同一个码：对上了自己录的这个版本
  await typeCode(page, DISC);
  const main = visible(page);
  await expect(main.getByText(DISC_TITLE, { exact: true })).toBeVisible();
  await expect(main.getByText(/你已经录过 1 份这个版本/)).toBeVisible();
});

test("没查到的条码记在一件自由添加的藏品上；再扫一次，认得出的就是它", async ({ page }) => {
  const code = ean13("456000123456");
  const title = `扫码手办 ${run}`;
  await typeCode(page, code);

  // 没查到：从自由添加开始，条码在藏品的“条码”一栏里，其余的随手写在备注里
  await expect(notice(page, "没查到这个条码")).toBeVisible();
  await expect(page.getByLabel("条码", { exact: true })).toHaveValue(code);
  await page.getByLabel("名称").fill(title);
  await page.getByLabel("备注", { exact: true }).fill("盲盒抽的");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  const itemUrl = page.url();
  // 详情页上条码是自己的一行，没有混进备注里
  await expect(fact(page, code)).toBeVisible();
  await expect(page.locator("dl dd").filter({ hasText: "盲盒抽的" })).toHaveText("盲盒抽的");

  // 再输一次同一个码：认出是这件，带过去看
  await typeCode(page, code);
  await expect(notice(page, "这个条码对应的东西你已经录过了")).toBeVisible();
  await page.getByRole("link", { name: "打开看看" }).click();
  await expect(page).toHaveURL(itemUrl);
});

test("浏览器没有自带识别时用解码库：Safari、Firefox 走的是这条路", async ({ page }) => {
  // 另开一个浏览器环境，把 Chrome 自带的条码识别去掉，逼它用解码库
  const context = await page.context().browser()!.newContext({
    storageState: await page.context().storageState(),
  });
  // 这个环境里的每个页面开始运行之前都先执行它
  await context.addInitScript(() => {
    Object.defineProperty(window, "BarcodeDetector", { value: undefined, configurable: true });
  });
  // 解码程序是不是从自己这里拿的
  const wasmRequests: string[] = [];
  context.on("request", (request) => {
    if (request.url().includes("/api/wasm/zxing-reader")) wasmRequests.push(request.url());
  });

  const code = ean13("400638133393");
  // 这个环境不是 Playwright 按配置建的，没有默认的地址，要自己拼。扫码页的网址上要带着盒子
  const baseURL = test.info().project.use.baseURL!;
  const scanUrl = new URL(`/add/scan?box=${await sharedBox(page)}`, baseURL).href;
  const bare = await context.newPage();
  // 解码那一边要是出了错，把它打出来
  bare.on("console", (message) => {
    if (message.type() === "error") console.log("[解码库] 浏览器报错：", message.text());
  });
  bare.on("pageerror", (error) => console.log("[解码库] 页面出错：", error.message));
  try {
    await bare.goto(scanUrl);
    // 和 helpers.ts 里的 open 一样：等浏览器接管完页面，否则输入框上还没有挂事件
    await expect(bare.locator("[id^='S:'], [id^='B:']")).toHaveCount(0);
    await bare.waitForLoadState("networkidle");
    await bare.locator("input[type=file]").nth(1).setInputFiles(barcodeImage(code));
    await expect(bare).toHaveURL(new RegExp(`/items/new\\?entry=scan&barcode=${code}`));

    expect(wasmRequests.length).toBeGreaterThan(0);
    // 网址上带着解码库的版本，库升级了网址也跟着变
    expect(wasmRequests[0]).toMatch(/\/api\/wasm\/zxing-reader\?v=\d+\.\d+\.\d+$/);
    await expect(bare.getByLabel("条码", { exact: true })).toHaveValue(code);
  } finally {
    await context.close();
  }
});

test("目录里没有的书去豆瓣找：找到了就加进目录，ISBN 用扫到的 13 位", async ({ page }) => {
  asked.length = 0;
  await typeCode(page, FOUND_ISBN);
  await expect(page).toHaveURL(new RegExp(`/items/new\\?entry=scan&barcode=${FOUND_ISBN}`));

  const main = visible(page);
  await expect(notice(page, "豆瓣上找到了这本书")).toBeVisible();
  await expect(main.getByText(FOUND_TITLE, { exact: true })).toBeVisible();
  // 作者在卡片上有一次，带出来的那一格还有一次：认卡片上的，限定在卡片里找
  await expect(workCard(page).getByText(FOUND_AUTHOR)).toBeVisible();
  // 封面也下到了
  await expect(workCard(page).locator("img")).toHaveAttribute("src", /^\/media\//);
  // 豆瓣只被问了两次：按 ISBN 找，跟着跳到条目页
  expect(asked).toEqual([`/isbn/${FOUND_ISBN}/`, `/subject/${stamp}7/`]);

  await page.getByLabel("备注", { exact: true }).fill("书房 H 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 版本上记的是扫到的 13 位写法，不是条目页上的 10 位
  await expect(fact(page, FOUND_ISBN)).toBeVisible();
  await expect(fact(page, "扫码出版社")).toBeVisible();

  // 再扫一次就不用问豆瓣了：已经在目录里
  asked.length = 0;
  await typeCode(page, FOUND_ISBN);
  await expect(visible(page).getByText(/你已经录过 1 份这个版本/)).toBeVisible();
  expect(asked).toEqual([]);
});

test("豆瓣上也没有：说一声没查到，ISBN 先记在版本上，保存之后能接着扫", async ({ page }) => {
  asked.length = 0;
  const title = `扫码没找到的书 ${run}`;
  await typeCode(page, MISSING_ISBN);

  await expect(notice(page, "目录里没有这个 ISBN，豆瓣上也没找到")).toBeVisible();
  // 是 ISBN，所以从“书籍”开始填，ISBN 已经放上
  await expect(page.getByRole("radio", { name: "书籍" })).toHaveAttribute("aria-checked", "true");
  // ISBN 已经记在 ISBN 一栏里，这一栏填过了，所以“更多信息”自己就摊开着
  await expect(page.getByLabel("ISBN")).toBeVisible();
  await expect(page.getByLabel("ISBN")).toHaveValue(MISSING_ISBN);
  expect(asked).toEqual([`/isbn/${MISSING_ISBN}/`]);

  await page.getByLabel("标题").fill(title);
  await page.getByLabel("作者").fill("某人");
  await page.getByRole("button", { name: "保存并再扫一个", exact: true }).click();

  // 回到扫码页，浮一条提示，点“查看”能回到刚存好的那一件
  await expect(page).toHaveURL(/\/add\/scan(\?|$)/);
  await expect(page.getByText(`已保存《${title}》`)).toBeVisible();
  await page.getByRole("button", { name: "查看", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, MISSING_ISBN)).toBeVisible();
});

test("豆瓣拒绝访问：说明原因，ISBN 照常记下，之后两个小时内不再去问", async ({ page }) => {
  asked.length = 0;
  await typeCode(page, BLOCKED_ISBN);
  await expect(notice(page, "豆瓣暂时拒绝了访问")).toBeVisible();
  await expect(page.getByLabel("ISBN")).toHaveValue(BLOCKED_ISBN);
  expect(asked).toEqual([`/isbn/${BLOCKED_ISBN}/`]);

  // 再输一个没见过的 ISBN：直接说目录里没有，不去问豆瓣
  asked.length = 0;
  await typeCode(page, AFTER_ISBN);
  await expect(notice(page, "目录里没有这个 ISBN，起个名字就能存")).toBeVisible();
  await expect(page.getByLabel("ISBN")).toHaveValue(AFTER_ISBN);
  expect(asked).toEqual([]);
});

test("校验位不对的号码不会被拿去查", async ({ page }) => {
  asked.length = 0;
  await openScan(page);
  await page.getByRole("button", { name: "手输号码" }).click();
  await page.getByLabel("条码下面那一串号码").fill("4006381333932");
  await page.getByRole("button", { name: "查一下", exact: true }).click();

  await expect(page.getByRole("status").filter({ hasText: "这个号码没读对" })).toBeVisible();
  await expect(page).toHaveURL(/\/add\/scan\?box=[0-9a-f-]{36}$/);
});
