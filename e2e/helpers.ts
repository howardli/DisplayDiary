import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import { promisify } from "node:util";
import { expect, type Page } from "@playwright/test";
import { E2E_DATABASE_URL, E2E_DATA_DIR, E2E_EMAIL, E2E_PASSWORD } from "../playwright.config";

/** 应用里每个页面都有的退出按钮，用它判断当前是不是已经登录。 */
export async function expectSignedIn(page: Page) {
  await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();
}

export async function expectSignedOut(page: Page) {
  await expect(page).toHaveURL(/\/login($|\?)/);
  await expect(page.getByRole("button", { name: "登录" })).toBeVisible();
}

/**
 * 每个页面报一个不一样的来源地址。登录是按来源限流的（src/lib/auth/throttle.ts），
 * 一百多个用例都从 127.0.0.1 来，会被它自己拦住。要试“同一个来源试太多次”的用例自己定死一个地址。
 */
export const randomIp = () =>
  `10.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 253)}`;

/**
 * 每次运行给名字用的后缀，反复跑也不会互相干扰。只用字母：藏品搜索是把搜索词切开、每个词当子串去找的
 * （见 src/lib/items/queries/search-sql.ts），后缀里带着数字的话，搜「专辑 1 abc123」时「1」会在
 * 「专辑 2 abc123」的后缀里也找到，多出一张卡片。时间戳按 26 进制写出来，每一位是一个字母。
 */
export function runTag(): string {
  let time = Date.now();
  let tag = "";
  // 九位：26 的九次方比毫秒级的时间戳大好几倍
  for (let digit = 0; digit < 9; digit++) {
    tag = String.fromCharCode(97 + (time % 26)) + tag;
    time = Math.floor(time / 26);
  }
  return tag;
}

/** 让这个页面报一个固定的来源地址。“同一个来源试太多次”的用例用；平时用 login，它随机挑一个。 */
export const reportIp = (page: Page, ip: string) =>
  page.setExtraHTTPHeaders({ "x-real-ip": ip });

/** 登录，并确认回到了应用里。已经登录的话什么都不用做。默认用测试的那个账号。 */
export async function login(page: Page, email = E2E_EMAIL, password = E2E_PASSWORD) {
  await reportIp(page, randomIp());
  await open(page, "/login");
  // 已经登录时登录页会直接跳走，不会出现密码框
  const passwordBox = page.getByLabel("密码");
  if (await passwordBox.isVisible()) {
    await page.getByLabel("邮箱").fill(email);
    await passwordBox.fill(password);
    await page.getByRole("button", { name: "登录" }).click();
  }
  await expectSignedIn(page);
}

/** 退出登录，并确认回到了登录页。每个测试结束时调用，不影响下一个测试。 */
export async function logout(page: Page) {
  await page.getByRole("button", { name: "退出登录" }).click();
  await expectSignedOut(page);
}

/**
 * 打开首页的筛选面板。类别、标签、形态、排序、视图这些都在里面。
 * 在里面改了条件面板不会关，列表在后面即时刷新；要操作页面上的东西之前先把它收起来。
 */
export async function openFilters(page: Page) {
  await page.getByRole("button", { name: /^筛选/ }).click();
  await expect(page.getByRole("dialog", { name: "筛选" })).toBeVisible();
}

/** 按“完成”收起筛选面板。 */
export async function closeFilters(page: Page) {
  await page.getByRole("dialog", { name: "筛选" }).getByRole("button", { name: "完成" }).click();
  await expect(page.getByRole("dialog", { name: "筛选" })).toBeHidden();
}

/**
 * 打开一个页面，等浏览器接管完成再返回。
 *
 * 依赖请求数据的内容是先由服务器流式送来（放在一个隐藏的容器里），
 * 等浏览器接管页面时再渲染一遍。接管之前页面里同时有两份，定位元素会撞车，
 * 所以要等隐藏的那份被移除。
 */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await settle(page);
}

// 等页面稳定下来：接管完成、网络静下来
async function settle(page: Page) {
  // S: 是服务器先送来的那份内容，B: 是等着被替换的占位。
  await expect(page.locator("[id^='S:'], [id^='B:']")).toHaveCount(0);
  // 内容有时要等浏览器接管之后才画出来，所以再等网络静下来（脚本都加载完了）。
  await page.waitForLoadState("networkidle");
}

// ---------- 录入只能在盒子里进行 ----------

/**
 * 很多用例都要往表单里录东西，而录入只能在盒子里进行：表单、添加页的网址上都要带着盒子。
 * 所以整套测试共用一个盒子：谁先用谁建，之后都用它，用例录的东西也都落在它里面。
 * 每次运行之前盒子会被清空，所以名字不用带时间戳。别的用例把它删了的话，再建一个就是。
 */
const SHARED_BOX = "测试盒子";
// 记着共用的盒子的编号，免得每用一次都回首页去认
let sharedBoxId: string | undefined;

export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 首页上盒子那一格是个链接，读出来是“盒子名，几件”（空盒子是“还是空的”）
const boxLink = (page: Page, name: string) =>
  page.getByRole("main").getByRole("link", { name: new RegExp(`^${escapeRegExp(name)}，`) });

/** 测试库被整个清过之后调用：记着的那个盒子已经不在了，下次用到时重新认。 */
export function forgetSharedBox(): void {
  sharedBoxId = undefined;
}

/** 在首页上新建一个盒子，返回它的地址。 */
export async function createBox(page: Page, name: string): Promise<string> {
  await open(page, "/");
  await page.getByRole("button", { name: "新建盒子" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByRole("button", { name: "新建" }).click();
  await expect(dialog).toBeHidden();
  const link = boxLink(page, name);
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^\/boxes\/[0-9a-f-]{36}$/);
  return href ?? "";
}

/** 共用的那个盒子的编号。首页上还没有就在“新建盒子”里建一个。 */
export async function sharedBox(page: Page): Promise<string> {
  if (sharedBoxId) return sharedBoxId;
  await open(page, "/");
  const link = boxLink(page, SHARED_BOX);
  const href = (await link.count()) > 0 ? await link.getAttribute("href") : await createBox(page, SHARED_BOX);
  sharedBoxId = (href ?? "").split("/").pop();
  if (!sharedBoxId) throw new Error("共用的盒子没建出来");
  return sharedBoxId;
}

/**
 * 打开一个只能在盒子里进行的页面，网址上带着共用的盒子。pathOf 收到盒子的编号，返回地址。
 * 盒子被别的用例删了的话，页面会把人送回首页（或者报找不到）：这时重建一个再来一次。
 */
async function openInSharedBox(page: Page, pathOf: (boxId: string) => string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const boxId = await sharedBox(page);
    const response = await page.goto(pathOf(boxId));
    await settle(page);
    if (response?.status() !== 404 && new URL(page.url()).pathname !== "/") return;
    sharedBoxId = undefined;
  }
  throw new Error("共用的盒子建不出来，进不去要在盒子里才能打开的页面");
}

const withQuery = (prefix: string, query: string) => (query ? `${prefix}&${query}` : prefix);

/** 共用的那个盒子的页面。用例录的东西都在它里面，以前是去“未装盒”里找的。 */
export async function openSharedBox(page: Page) {
  await openInSharedBox(page, (boxId) => `/boxes/${boxId}`);
}

/**
 * 在盒子里打开录入表单，新录的藏品会放进这个盒子。
 * query 是接在网址后面的查询参数，比如 "category=game"。不给盒子就用共用的那个。
 */
export async function openForm(page: Page, query = "", boxId?: string) {
  const path = (id: string) => withQuery(`/items/new?box=${id}`, query);
  if (!boxId) return openInSharedBox(page, path);
  await page.goto(path(boxId));
  await settle(page);
}

/** 在共用的盒子里打开添加页：搜索、拍照、手动填写的入口。 */
export async function openAdd(page: Page, query = "") {
  await openInSharedBox(page, (boxId) => withQuery(`/add?box=${boxId}`, query));
}

/**
 * 选中作品或版本后带出来的字段：同一套字段，带着值，只能看。按字段的名字找（isbn、platform、author 这些）。
 * 它们收在“更多信息”最底下的“目录里的资料”里（一开始是收着的）：要先用 openDetails 点开。
 */
export const brought = (page: Page, key: string) =>
  page.locator(`[data-slot=locked-field][data-field=${key}]`);

/**
 * 表单最上面那张作品卡：选中的作品和版本，封面、标题、资料都在上面。
 * 带出来的资料在“更多信息”里还有一份（只能看），同一个词页面里会出现两次，所以要认卡片上的就限定在卡片里找。
 */
export const workCard = (page: Page) =>
  page.locator('[data-slot="work-card"]').filter({ visible: true });

/**
 * 作品卡上版本的那一行（见 src/components/item-form/work-block.tsx 的 VersionLine）：写着现在用的是哪个版本，
 * 后面跟着换一个的办法。新录时选用的现成版本（existing）和编辑时这一件挂着的版本（editing）画的是同一个地方，
 * 按 data-kind 分。在选中的作品下面新填一个版本时（new），这一行只是一句说明。
 */
const versionLine = (page: Page, kind: "existing" | "editing" | "new") =>
  page.locator(`[data-slot=version-line][data-kind=${kind}]`).filter({ visible: true });

/** 新录一件、选用了目录里的或者自己填过的现成版本：作品卡上写着它是哪个版本的那一行。 */
export const existingVersion = (page: Page) => versionLine(page, "existing");

/** 编辑一件挂着版本的藏品：作品卡上写着它挂的是哪个版本的那一行。 */
export const editingVersion = (page: Page) => versionLine(page, "editing");

/**
 * 详情页里某一条信息的“内容”部分。
 * 只看看得见的：编辑页的“目录里的资料”也是一张这样的表，从编辑页存完回到详情页时它还隐藏着留在文档里，
 * 同一个值会出现两次。
 */
export const fact = (page: Page, value: string) =>
  page
    .locator("dl dd")
    .filter({ visible: true })
    .filter({ hasText: new RegExp(`^${value}$`) });

/** 页内跳转之后，上一个页面还会隐藏着留在文档里，所以只看看得见的那个。 */
export const visibleMain = (page: Page) => page.locator("main").filter({ visible: true });

/** 添加页上手填名称的框，和它上面的搜索框。 */
export const nameBox = (page: Page) => page.getByRole("textbox", { name: "名称" });
export const searchBox = (page: Page) => page.getByRole("textbox", { name: "搜索" });

/**
 * 在标题框里填上名字，点联想底下的“新建《名字》”，字段才出来，自己填。
 * 所有类别一个走法，只看它的基本信息或版本上有没有要填的（见 src/components/item-form/form-layout.ts 的 pickFirst）。
 * 那一行要等查完了才出来，所以这儿等着它
 */
export async function startHandFilling(page: Page, title: string) {
  await page.getByLabel("标题", { exact: true }).fill(title);
  await page
    .getByRole("listbox", { name: "已经录过的" })
    .getByRole("option", { name: `新建《${title}》` })
    .click();
}

/** 等表单里的照片都传完：保存按钮可以点了，缩略图换成了服务器上的地址。 */
export async function waitForUploads(page: Page) {
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeEnabled();
  const images = page.locator("ul li img");
  await expect(images.first()).toHaveAttribute("src", /^\/media\//, { timeout: 15000 });
}

/**
 * 录入表单里选填的东西都收在“更多信息”里：两个日期、盒子、标签、模板里选填的字段、目录里带出来的资料。
 * 要填它们之前先点开；已经开着就不动（编辑一件填过的藏品时，表单会自己摊开）。
 */
export async function openDetails(page: Page) {
  const entry = page.getByText("更多信息", { exact: true }).filter({ visible: true });
  const open = await entry.locator("xpath=ancestor::details[1]").getAttribute("open");
  if (open === null) await entry.click();
}

/**
 * 日期只能从面板上选，不能打字。value 是 2019、2019-10 或者 2019-10-05：
 * 写到哪一层就选到哪一层，只选到年、年月的，选完把面板收起来。
 */
export async function pickDate(page: Page, label: string, value: string) {
  const [year, month, day] = value.split("-");
  await page.getByLabel(label, { exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择日期" }).filter({ visible: true });
  // 已经选到年月的，一打开停在月份或者日子那一层（接着往下选）：先点面包屑回到年份
  const crumb = picker.getByRole("button", { name: /^\d{4}年$/ });
  if ((await crumb.count()) > 0) await crumb.first().click();
  // 年份一页二十年，要的不在这一页就往早的翻
  const wanted = picker.getByRole("button", { name: year, exact: true });
  for (let turn = 0; (await wanted.count()) === 0 && turn < 20; turn += 1) {
    await picker.getByRole("button", { name: "更早的年份" }).click();
  }
  await wanted.click();
  if (month) {
    await picker.getByRole("button", { name: `${Number(month)}月`, exact: true }).click();
  }
  // 选了日子面板自己收起；只到年月的，点别处收起
  if (day) await picker.getByRole("button", { name: String(Number(day)), exact: true }).click();
  else await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
}

// ---------- 跑脚本 ----------

/**
 * 走真实的脚本，连的是测试数据库，不碰开发数据。交回它打印的话（标准输出和标准错误接在一起）。
 * 必须异步等它：封面所在的图片服务跑在这个进程里，同步等待的话它就没法应答了。
 */
export async function runScript(script: string, args: string[]): Promise<string> {
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", script, ...args],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: E2E_DATABASE_URL,
        DATA_DIR: E2E_DATA_DIR,
        // 仅测试脚本允许从本机 127.0.0.1 临时图片服务拉封面
        ALLOW_LOCAL_COVERS: "1",
      },
    },
  );
  // 封面没下到这类提醒走的是标准错误，一并收着
  return stdout + stderr;
}

// ---------- 本地的假服务器 ----------
// 测试不访问外网：封面从测试进程里开的图片服务上拿，豆瓣是一台假的（见 adopt.spec.ts、subject-link.spec.ts）。

/** 测试进程里开起来的一台本地服务：地址，和关掉它的办法。 */
export interface LocalServer {
  base: string;
  close: () => Promise<void>;
}

/**
 * 把一台现成的服务在本机上开起来。port 平时不给，随便挑一个空着的；
 * 假的豆瓣要定死端口，因为测试服务器的环境变量得在它启动之前就写好。
 */
export async function listen(server: Server, port = 0): Promise<LocalServer> {
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const { port: chosen } = server.address() as { port: number };
  return {
    base: `http://127.0.0.1:${chosen}`,
    // 没开起来过的关掉也不报错：开到一半就失败了的，收尾时照样能调
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** 只发同一张图的图片服务：目录里的封面要下的时候都从它上面拿。 */
export async function imageServer(png: Buffer): Promise<LocalServer> {
  return listen(
    createServer((_request, response) => {
      response.writeHead(200, { "content-type": "image/png" });
      response.end(png);
    }),
  );
}

/** 假的豆瓣上一本书的条目页，从真实的页面上裁下来的结构。 */
export function bookPage(book: {
  title: string;
  author: string;
  isbn: string;
  publisher: string;
  coverUrl: string;
}): string {
  const { title, author, isbn, publisher, coverUrl } = book;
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
      出版社：${publisher}<br>
      出版年：2001-3<br>
      ISBN：${isbn}<br>
      装帧：精装
    </div>
    <div><strong class="ll rating_num " property="v:average"> 9.1 </strong></div>
    <div><span property="v:votes">300</span>人评价</div>
  </div>
</body></html>`;
}
