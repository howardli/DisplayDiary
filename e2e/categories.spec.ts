import { expect, test, type Page } from "@playwright/test";
import { closeFilters, login, logout, open, openDetails, openFilters, openForm, openSharedBox, sharedBox } from "./helpers";

// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const run = Date.now().toString(36);
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await login(page);
});

test.afterEach(async ({ page }) => {
  // 页面可能已经跳走了，退出按钮不一定还在，找不到就跳过
  const logoutButton = page.getByRole("button", { name: "退出登录" });
  if (await logoutButton.isVisible().catch(() => false)) await logout(page);
});

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

/** 在录入表单里新建一个类别，建好之后它就选上了。template 是它用的模板的名字。 */
async function createCategory(page: Page, name: string, template: string) {
  await page.getByRole("button", { name: "新建类别" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByLabel("模板").selectOption({ label: template });
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
}

test("自由添加的藏品，编辑时可以改成标品", async ({ page }) => {
  const name = `杯子 ${run}`;
  await openForm(page);
  await page.getByLabel("名称").fill(name);
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  const url = page.url();
  // 自由添加的没有类别标签
  await expect(page.getByText("其他", { exact: true })).toHaveCount(0);

  await open(page, `${new URL(url).pathname}/edit`);
  // 选了标品的类别，模板里的字段（作者、出版社这些）就都出来了，都是选填的，收在“更多信息”里
  await page.getByRole("radio", { name: "书籍" }).click();
  await expect(page.getByLabel("作者")).toBeHidden();
  await openDetails(page);
  await expect(page.getByLabel("出版社")).toBeVisible();
  // 标品有常用的标签
  await expect(page.getByRole("button", { name: "添加标签 想读" })).toBeVisible();
  await page.getByLabel("作者").fill("某人");
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(url);
  await expect(fact(page, "某人")).toBeVisible();
  await expect(page.getByText("书籍", { exact: true }).first()).toBeVisible();

  // 记了作品和版本之后，只能换成字段相同的类别
  await open(page, `${new URL(url).pathname}/edit`);
  await expect(page.getByRole("radio", { name: "游戏" })).toBeDisabled();
  await expect(page.getByRole("radio", { name: "游戏" })).toHaveAttribute(
    "title",
    /已经按“书籍”记了基本信息和版本/,
  );
  // 选中的那个还是能点的
  await expect(page.getByRole("radio", { name: "书籍" })).toBeEnabled();
});

test("字段相同的类别之间可以互换，作品和版本的信息都留着", async ({ page }) => {
  const name = `唱片 ${run}`;
  const category = `黑胶 ${run}`;
  await openForm(page, "category=music");
  await page.getByLabel("标题").fill(name);
  // 模板里的字段都是选填的，收在“更多信息”里
  await openDetails(page);
  await page.getByLabel("艺术家").fill("某人");
  await page.getByLabel("媒体格式").selectOption("lp");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  const path = new URL(page.url()).pathname;

  await open(page, `${path}/edit`);
  await createCategory(page, category, "唱片");
  // 填过的字段都在，“更多信息”自己摊开着；换过去之后什么都没有丢，不用重新填
  await expect(page.getByLabel("艺术家")).toHaveValue("某人");
  await expect(page.getByLabel("媒体格式")).toHaveValue("lp");
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.getByText(category, { exact: true }).first()).toBeVisible();
  await expect(fact(page, "某人")).toBeVisible();
  await expect(fact(page, "LP")).toBeVisible();
});

test("管理类别：藏起来、放出来、改名，里面有藏品时不能删", async ({ page }) => {
  const name = `杂志 ${run}`;
  const renamed = `期刊 ${run}`;
  const title = `某本杂志 ${run}`;
  await openForm(page);
  await createCategory(page, name, "书籍");
  await page.getByLabel("标题").fill(title);
  await openDetails(page);
  await page.getByLabel("作者").fill("某编辑部");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);

  await openForm(page);
  await page.getByRole("button", { name: "管理类别" }).click();
  const dialog = page.getByRole("dialog");

  // 里面有藏品时不能删
  await dialog.getByRole("button", { name: `删除“${name}”` }).click();
  await dialog.getByRole("button", { name: "确认删除" }).click();
  await expect(dialog.getByText(`还有藏品在“${name}”里`)).toBeVisible();

  // 改名
  await dialog.getByRole("button", { name: `给“${name}”改名` }).click();
  await dialog.getByLabel("新的名字").fill(renamed);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog.getByText(renamed, { exact: true })).toBeVisible();

  // 藏起来之后表单里看不到它，首页的筛选面板里也没有
  await dialog.getByRole("button", { name: `把“${renamed}”藏起来` }).click();
  await expect(dialog.getByText("已隐藏")).toBeVisible();
  await dialog.getByRole("button", { name: "完成" }).click();
  await expect(page.getByRole("radio", { name: renamed })).toHaveCount(0);
  await open(page, "/");
  await openFilters(page);
  await expect(page.getByRole("combobox", { name: "类别" }).locator(`option:has-text("${renamed}")`)).toHaveCount(0);
  await closeFilters(page);
  // 里面的藏品不受影响，照样显示（首页上是一格格盒子，卡片在共用的测试盒子里）
  await openSharedBox(page);
  await expect(page.getByRole("link", { name: title })).toHaveCount(1);

  // 放出来
  await openForm(page);
  await page.getByRole("button", { name: "管理类别" }).click();
  await page.getByRole("dialog").getByRole("button", { name: `把“${renamed}”放出来` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "完成" }).click();
  await expect(page.getByRole("radio", { name: renamed })).toBeVisible();
});

test("名字不能重复，内置的类别不能改名和删除", async ({ page }) => {
  await openForm(page);
  await page.getByRole("button", { name: "新建类别" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill("书籍");
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog.getByText("已经有一个叫这个名字的类别了")).toBeVisible();
  await dialog.getByRole("button", { name: "取消" }).click();

  await page.getByRole("button", { name: "管理类别" }).click();
  const manage = page.getByRole("dialog");
  await expect(manage.getByRole("button", { name: "给“书籍”改名" })).toHaveCount(0);
  await expect(manage.getByRole("button", { name: "删除“书籍”" })).toHaveCount(0);
  // 内置的只能藏起来或者挪位置
  await expect(manage.getByRole("button", { name: "把“书籍”藏起来" })).toBeVisible();
});

test("删掉藏品之后，没有别的藏品在用的标签也跟着没了", async ({ page }) => {
  const name = `明信片 ${run}`;
  const tag = `纪念 ${run}`;
  await openForm(page);
  await page.getByLabel("名称").fill(name);
  await openDetails(page);
  await page.getByRole("textbox", { name: "标签" }).fill(tag);
  await page.getByRole("textbox", { name: "标签" }).press("Enter");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const url = page.url();

  await open(page, "/");
  await openFilters(page);
  await expect(page.getByRole("combobox", { name: "标签" })).toBeVisible();
  await closeFilters(page);

  // 这件藏品在共用的测试盒子里：删掉以后回到那个盒子
  const box = `/boxes/${await sharedBox(page)}`;
  await open(page, url);
  await page.getByRole("button", { name: "删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page).toHaveURL((url) => url.pathname === box);

  // 筛选面板里找不到这个标签的选项了
  await openFilters(page);
  const option = page.getByRole("combobox", { name: "标签" }).locator(`option:has-text("${tag}")`);
  if (await option.count()) await expect(option).toHaveCount(0);
});
