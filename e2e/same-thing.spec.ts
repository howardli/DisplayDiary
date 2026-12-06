import { expect, test, type Page } from "@playwright/test";
import { brought, login, logout, openDetails, openForm, workCard } from "./helpers";

// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const run = Date.now().toString(36);
const TITLE = `归类测试小说 ${run}`;
const AUTHOR = `归类测试作者 ${run}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

// 用户看不见作品：自己录的东西保存时，由系统按规矩归到已经录过的下面（见 src/lib/items/same-thing.ts），
// 联想里同一样东西只占一行。这里用手填的书试：书是按名字和作者认的。

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await login(page);
});

test.afterEach(async ({ page }) => {
  // 页面可能已经跳走了，退出按钮不一定还在，找不到就跳过
  const logoutButton = page.getByRole("button", { name: "退出登录" });
  if (await logoutButton.isVisible().catch(() => false)) await logout(page);
});

/** 详情页里某一条信息的“内容”部分 */
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

/** 标题输入框下面联想出来的列表。 */
const list = (page: Page) => page.getByRole("listbox", { name: "已经录过的" });
const save = (page: Page) => page.getByRole("button", { name: "保存", exact: true });

/** 打开书籍的表单，填上名字，把联想列表收起来：不从里面选，照样自己往下填。 */
async function typeTitle(page: Page, title: string) {
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(title);
  await page.getByRole("heading", { name: "版本", exact: true }).click();
  await expect(list(page)).toHaveCount(0);
}

test("名字和作者都一样的归到已有的下面；版本资料也一样时，直接用那个版本", async ({ page }) => {
  await typeTitle(page, TITLE);
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);

  // 再录一本，名字和作者都一样。联想里已经有它了，底下贴着的那一行不是“新建”，是“加一个自己的版本”
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await expect(list(page).getByRole("option")).toHaveCount(2);
  await expect(
    list(page).getByRole("option", { name: `给《${TITLE}》加一个自己的版本` }),
  ).toBeVisible();
  // 不从联想里选，自己照样填一遍
  await page.getByRole("heading", { name: "版本", exact: true }).click();
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await save(page).click();

  // 两件藏品用的是同一个版本：详情页上说得很清楚，联想里它还是一行，写着两件
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByText("还有 1 个藏品用的是同一个版本", { exact: false })).toBeVisible();
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await expect(list(page).getByRole("option")).toHaveCount(2);
  await expect(list(page).getByRole("option", { name: /2 个藏品$/ })).toHaveCount(1);
});

test("作者一样、出版社不一样的归到同一样东西下面，另成一个版本；作者不一样的才是另一样东西", async ({
  page,
}) => {
  await typeTitle(page, TITLE);
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await page.getByLabel("出版社").fill("乙出版社");
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);

  // 联想里还是一行，现在是两个版本
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await expect(list(page).getByRole("option")).toHaveCount(2);
  await expect(list(page).getByRole("option", { name: /2 个版本 · 已有 3 件$/ })).toHaveCount(1);

  // 名字一样、作者是另一个人：另一样东西，各占一行
  await page.getByRole("heading", { name: "版本", exact: true }).click();
  await openDetails(page);
  await page.getByLabel("作者").fill(`别人 ${run}`);
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);

  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await expect(list(page).getByRole("option", { name: /2 个版本 · 已有 3 件$/ })).toHaveCount(1);
  await expect(list(page).getByRole("option", { name: /1 个藏品$/ })).toHaveCount(1);
  await expect(list(page).getByRole("option")).toHaveCount(3);
});

test("名字很短、拆不出能模糊找的一段的（每一段都只有两个字符），按整个名字找，不分大小写", async ({
  page,
}) => {
  // “UP 12 34 56”这样的：每一段都太短，拿来模糊找走不了索引，只能按整个名字比
  const short = `UP ${Date.now().toString().slice(-6).replace(/(\d{2})(?=\d)/g, "$1 ")}`;
  await typeTitle(page, short);
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);

  // 再录一本，只把大小写换了：还是归到原来的那个版本上
  await typeTitle(page, short.toLowerCase());
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByText("还有 1 个藏品用的是同一个版本", { exact: false })).toBeVisible();
  // 系统替人认了亲，详情页上说一声，不然不知道名字被换成了已有的写法
  await expect(page.getByText("这样东西之前就录过", { exact: false })).toBeVisible();

  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(short);
  await expect(list(page).getByRole("option", { name: /2 个藏品$/ })).toHaveCount(1);
});

test("联想底下那一行：点“加一个自己的版本”，名字和作者用已有的，只填版本自己的", async ({ page }) => {
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await list(page).getByRole("option", { name: `给《${TITLE}》加一个自己的版本` }).click();

  // 这个名字下不止一个版本：先挑是哪一个，这里自己填一个新的
  await expect(workCard(page)).toContainText(TITLE);
  await expect(workCard(page)).toContainText(AUTHOR);
  await page.getByRole("button", { name: "没有我这一版，自己填" }).click();
  await expect(page.getByText("下的新版本", { exact: false })).toBeVisible();

  // 名字和作者用已有的：这样东西是自己录的，作者带着原来的值、照常能改；出版社是这一版自己的，照常填
  await openDetails(page);
  await expect(page.getByLabel("作者")).toHaveValue(AUTHOR);
  await expect(brought(page, "author")).toHaveCount(0);
  await page.getByLabel("出版社").fill("丙出版社");
  await save(page).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, AUTHOR)).toBeVisible();
  await expect(fact(page, "丙出版社")).toBeVisible();

  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await expect(list(page).getByRole("option", { name: /3 个版本 · 已有 4 件$/ })).toHaveCount(1);
});
