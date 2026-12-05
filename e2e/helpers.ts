import { expect, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "../playwright.config";

/** 应用里每个页面都有的退出按钮，用它判断当前是不是已经登录。 */
export async function expectSignedIn(page: Page) {
  await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();
}

export async function expectSignedOut(page: Page) {
  await expect(page).toHaveURL(/\/login($|\?)/);
  await expect(page.getByRole("button", { name: "登录" })).toBeVisible();
}

/** 登录，并确认回到了应用里。已经登录的话什么都不用做。 */
export async function login(page: Page) {
  await open(page, "/login");
  // 已经登录时登录页会直接跳走，不会出现密码框
  const password = page.getByLabel("密码");
  if (await password.isVisible()) {
    await password.fill(E2E_PASSWORD);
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
 * 很多用例都要往表单里录东西，而录入只能在盒子里进行：表单、添加页、扫码页的网址上都要带着盒子。
 * 所以整套测试共用一个盒子：谁先用谁建，之后都用它，用例录的东西也都落在它里面。
 * 每次运行之前盒子会被清空，所以名字不用带时间戳。别的用例把它删了的话，再建一个就是。
 */
const SHARED_BOX = "测试盒子";
// 记着共用的盒子的编号，免得每用一次都回首页去认
let sharedBoxId: string | undefined;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const sharedBoxLink = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`^${escapeRegExp(SHARED_BOX)}，`) });

/** 测试库被整个清过之后调用：记着的那个盒子已经不在了，下次用到时重新认。 */
export function forgetSharedBox(): void {
  sharedBoxId = undefined;
}

/** 共用的那个盒子的编号。首页上还没有就在“新建盒子”里建一个。 */
export async function sharedBox(page: Page): Promise<string> {
  if (sharedBoxId) return sharedBoxId;
  await open(page, "/");
  if ((await sharedBoxLink(page).count()) === 0) {
    await page.getByRole("button", { name: "新建盒子" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("名字").fill(SHARED_BOX);
    await dialog.getByRole("button", { name: "新建" }).click();
    await dialog.waitFor({ state: "hidden" });
  }
  const href = await sharedBoxLink(page).getAttribute("href");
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

/** 在共用的盒子里打开添加页：搜索、扫码、拍照、手动填写的入口。 */
export async function openAdd(page: Page, query = "") {
  await openInSharedBox(page, (boxId) => withQuery(`/add?box=${boxId}`, query));
}

/** 在共用的盒子里打开扫码页。 */
export async function openScan(page: Page, query = "") {
  await openInSharedBox(page, (boxId) => withQuery(`/add/scan?box=${boxId}`, query));
}

/**
 * 选中作品或版本后带出来的字段：同一套字段，带着值，只能看。按字段的名字找（isbn、platform、author 这些）。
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
 * 录入表单里选填的东西都收在“更多信息”里。要填它们之前先点开；
 * 已经开着就不动（编辑一件填过的藏品时，表单会自己摊开）。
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
