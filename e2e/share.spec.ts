import type { Browser } from "@playwright/test";
import { expect, test, type Page } from "./test";
import { E2E_BASE_URL } from "../playwright.config";
import { createBox, escapeRegExp, expectSignedOut, open, openForm, runTag, waitForUploads } from "./helpers";
import { photo } from "./images";

// 分享：在详情页上生成一个链接，别人不用登录就能看到这一件的全部资料和照片；
// 关掉以后链接打不开；再分享是一个新的链接，旧的不会复活。
// 来看的人用另开的一个没登录的浏览器上下文。

// 每次运行用一个不一样的名字，反复跑也不会和上次的数据混在一起
const run = runTag();
const TITLE = `要分享的手办 ${run}`;
const BOX = `分享用的盒子 ${run}`;
// 备注可以有好几行。分享页上藏品这一层也给人看，所以它也在
const NOTES = `朋友送的生日礼物\n放在书架第二层 ${run}`;

const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;
const TOKEN = "[A-Za-z0-9_-]{43}";
// 分享链接是完整的地址：站点的地址加 /s/加令牌
const SHARE_LINK = new RegExp(`^https?://[^/]+/s/${TOKEN}$`);
// 聊天软件来抓预览卡片时报的身份。它只读 HTML，Next 会等页面的标题都齐了再回
const CRAWLER = {
  headers: { "user-agent": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" },
};

const saveButton = (page: Page) => page.getByRole("button", { name: "保存", exact: true });
// 详情页标题右边的分享按钮：没在分享时写着“分享”，分享着的时候写着“已分享”
const shareButton = (page: Page, name: "分享" | "已分享") =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "分享这件藏品" });
const linkBox = (page: Page) => dialog(page).getByLabel("分享链接");
// 详情页上的一张照片
const photoImage = (page: Page) => page.locator("main img").first();
// 首页上那个盒子的一格，和盒子页面里的一张卡片
const homeTile = (page: Page) => page.getByRole("link", { name: new RegExp(`^${escapeRegExp(BOX)}，`) });
const boxCard = (page: Page) => page.getByRole("link", { name: new RegExp(`^${escapeRegExp(TITLE)}`) });

test.describe.configure({ mode: "serial" });

// 这几个用例接着同一件藏品往下试，所以记在这儿
let itemPath = "";
let boxPath = "";
let photoId = "";
let firstLink = "";

/** 另开一个没登录的浏览器，当来到的人。交回它上面的页面，用完要关掉。 */
async function visitor(browser: Browser) {
  const context = await browser.newContext({ baseURL: E2E_BASE_URL });
  const page = await context.newPage();
  return { context, page };
}

/** 来的人这一页上“打不开了”的那句话。 */
const closedLink = (page: Page) => page.getByRole("heading", { name: "这个链接打不开了" });

/** 照片确实显示出来了（地址要带着令牌才取得到）。 */
async function expectPhotoShown(page: Page) {
  const image = photoImage(page);
  await expect(image).toHaveAttribute("src", new RegExp(`/media/${photoId}\\?size=\\w+&share=${TOKEN}`));
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

test("没分享的时候：链接打不开，图片也拒绝，卡片上没有记号", async ({ page, browser }) => {
  // 单独建一个盒子放它：首页的一格只露出盒子里排在最前面的三件，
  // 放进共用的测试盒子（前面的用例往里录了很多东西）的话，它排在最后，首页上露不出来
  boxPath = await createBox(page, BOX);
  // 录一件自由添加的藏品，带着一张照片和备注
  await openForm(page, "", boxPath.split("/").pop()!);
  await page.getByLabel("名称").fill(TITLE);
  await page.getByLabel("备注", { exact: true }).fill(NOTES);
  await page.locator("input[type=file]").setInputFiles(photo(0));
  await waitForUploads(page);
  await saveButton(page).click();

  await expect(page).toHaveURL(ITEM_URL);
  itemPath = new URL(page.url()).pathname;
  photoId = new URL((await photoImage(page).getAttribute("src"))!, E2E_BASE_URL).pathname.split("/").pop()!;
  // 还没分享：按钮上写着“分享”
  await expect(shareButton(page, "分享")).toBeVisible();

  // 盒子里的卡片上没有“已分享”，首页的那一格上也没有
  await open(page, boxPath);
  await expect(boxCard(page)).toHaveAttribute("aria-label", TITLE);
  await expect(boxCard(page).getByText("已分享")).toHaveCount(0);
  await open(page, "/");
  await expect(homeTile(page).locator("svg.lucide-link")).toHaveCount(0);

  // 来的人：分享页所在的路径不用登录就能打开，但没分享的打不开；自己的页面和图片照旧要登录
  const { context, page: guest } = await visitor(browser);
  await open(guest, `/s/${"x".repeat(43)}`);
  await expect(closedLink(guest)).toBeVisible();
  expect((await guest.request.get(`/media/${photoId}?size=thumb`)).status()).toBe(401);
  // 带着一个不对的令牌也不给
  expect((await guest.request.get(`/media/${photoId}?size=thumb&share=${"x".repeat(43)}`)).status()).toBe(401);
  await open(guest, itemPath);
  await expectSignedOut(guest);
  await context.close();
});

test("分享以后：别人不用登录就能看到资料和照片，卡片上标出已分享", async ({ page, browser }) => {
  await open(page, itemPath);
  await shareButton(page, "分享").click();
  await expect(dialog(page).getByText("包括备注", { exact: false })).toBeVisible();
  await dialog(page).getByRole("button", { name: "生成链接" }).click();

  // 链接出来了，是完整的地址
  await expect(linkBox(page)).toHaveValue(SHARE_LINK);
  firstLink = await linkBox(page).inputValue();
  await expect(dialog(page).getByRole("button", { name: "关闭分享" })).toBeVisible();
  // 服务器交回来以后就能点了
  await expect(dialog(page).getByRole("button", { name: "关闭分享" })).toBeEnabled();

  // 复制：剪贴板里就是这条链接
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await dialog(page).getByRole("button", { name: "复制链接" }).click();
  await expect(page.getByText("链接已复制")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(firstLink);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();

  // 按钮上写着“已分享”；首页的那一格上和盒子里的卡片上都标了出来
  await expect(shareButton(page, "已分享")).toBeVisible();
  await open(page, "/");
  await expect(homeTile(page).locator("svg.lucide-link")).toHaveCount(1);
  await open(page, boxPath);
  await expect(boxCard(page)).toHaveAttribute("aria-label", `${TITLE}，已分享`);

  // 来的人：不用登录，看到标题、备注、所在的盒和照片
  const { context, page: guest } = await visitor(browser);
  await open(guest, firstLink);
  await expect(guest.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(guest.locator("dl dd").filter({ hasText: "朋友送的生日礼物" })).toHaveText(NOTES);
  // 盒子只显示字，不是链接
  const boxBadge = guest.locator("[data-slot=badge]").filter({ hasText: new RegExp(`^${escapeRegExp(BOX)}$`) });
  await expect(boxBadge).toBeVisible();
  await expect(guest.getByRole("link", { name: BOX })).toHaveCount(0);
  await expectPhotoShown(guest);
  // 没有按钮
  for (const name of ["编辑", "删除", "分享", "已分享"]) {
    await expect(guest.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  // 页面上唯一进站内的地方是左上角的名字
  await expect(guest.getByRole("banner").getByRole("link", { name: "小物盒" })).toBeVisible();

  // 贴到聊天软件里的那张卡片：标题、一张图（带着令牌，来取的时候不用登录）。
  // 图要的是现转的 JPEG：图片存的虽然是 WebP，聊天软件读预览卡片上的图时多半只认 JPEG、PNG
  // 来抓的时候 Next 会等标题齐了再回，所以标题在 <head> 里（外层布局给每页的标题都加了站点名）
  const crawled = await guest.request.get(firstLink, CRAWLER);
  expect(crawled.status()).toBe(200);
  const head = await crawled.text();
  expect(head).toMatch(/<head>[\s\S]*<title>[^<]*<\/title>[\s\S]*<\/head>/);
  expect(head.match(/<title>([^<]*)<\/title>/)?.[1]).toBe(`${TITLE} · 小物盒`);
  await expect(guest.locator('meta[property="og:title"]')).toHaveAttribute("content", TITLE);
  const preview = await guest.locator('meta[property="og:image"]').getAttribute("content");
  expect(preview).toMatch(new RegExp(`/media/${photoId}\\?size=preview&share=${TOKEN}$`));
  const image = await guest.request.get(preview!);
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toMatch(/^image\/jpeg\b/);
  // 真的是一张 JPEG：文件开头两个字节是 ff d8
  expect((await image.body()).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  // 不收录，也不把网址带给别的站
  await expect(guest.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(guest.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");

  // 自己的那一页和不带令牌的图片地址，来的人还是进不去
  await open(guest, itemPath);
  await expectSignedOut(guest);
  expect((await guest.request.get(`/media/${photoId}?size=thumb`)).status()).toBe(401);
  await context.close();
});

test("关掉以后链接打不开；再分享是一个新的链接，旧的不会复活", async ({ page, browser }) => {
  await open(page, itemPath);
  // 分享着的：点开就是原来那条链接，没有换
  await shareButton(page, "已分享").click();
  await expect(linkBox(page)).toHaveValue(firstLink);
  await dialog(page).getByRole("button", { name: "关闭分享" }).click();
  await expect(dialog(page).getByRole("status")).toHaveText("链接已关闭，之前发出去的那个打不开了。");
  // 弹窗开着时后面的页面对读屏软件是藏起来的，先关掉它
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();

  // 关掉了：按钮上回到“分享”，卡片上的记号也没了
  await expect(shareButton(page, "分享")).toBeVisible();
  await open(page, boxPath);
  await expect(boxCard(page)).toHaveAttribute("aria-label", TITLE);
  await open(page, "/");
  await expect(homeTile(page).locator("svg.lucide-link")).toHaveCount(0);

  // 来的人：页面和带令牌的图片地址都打不开了
  const firstToken = firstLink.split("/").pop()!;
  const { context, page: guest } = await visitor(browser);
  await open(guest, firstLink);
  await expect(closedLink(guest)).toBeVisible();
  expect((await guest.request.get(`/media/${photoId}?size=thumb&share=${firstToken}`)).status()).toBe(401);
  // 聊天软件来抓，读到的只是“链接已关闭”，藏品的一个字都没有
  const html = await (await guest.request.get(firstLink, CRAWLER)).text();
  expect(html).toContain("这个链接打不开了");
  expect(html).not.toContain(TITLE);
  expect(html).not.toContain("朋友送的生日礼物");

  // 再分享：是一个新的链接
  await open(page, itemPath);
  await shareButton(page, "分享").click();
  await dialog(page).getByRole("button", { name: "生成链接" }).click();
  const secondLink = await linkBox(page).inputValue();
  expect(secondLink).toMatch(SHARE_LINK);
  expect(secondLink).not.toBe(firstLink);
  await page.keyboard.press("Escape");

  // 来的人：新的打得开，旧的还是打不开
  await open(guest, secondLink);
  await expect(guest.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expectPhotoShown(guest);
  await open(guest, firstLink);
  await expect(closedLink(guest)).toBeVisible();
  await context.close();

  // 再点开一次，还是这条链接：重复点不会把发出去的链接换掉
  await open(page, itemPath);
  await shareButton(page, "已分享").click();
  await expect(linkBox(page)).toHaveValue(secondLink);
});
