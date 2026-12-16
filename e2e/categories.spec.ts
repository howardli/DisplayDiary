import { expect, test, type Page } from "./test";
import {
  brought,
  closeFilters,
  fact,
  open,
  openDetails,
  openFilters,
  openForm,
  openSharedBox,
  runTag,
  sharedBox,
  workCard,
} from "./helpers";
import { catalogAlbum, catalogBook, importCatalog, pickFromCatalog } from "./fixtures";

// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const run = runTag();
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;
const BOOK = `分类测试书 ${run}`;
const AUTHOR = `分类测试作者 ${run}`;
const ALBUM = `分类测试唱片 ${run}`;
const ARTIST = `分类测试歌手 ${run}`;

test.describe.configure({ mode: "serial" });

// 书、唱片先从公共目录里找，找不到再自己填（见 src/components/item-form/form-layout.ts 的 pickFirst）：
// 用例从目录里选的那几件，先走真实的导入脚本进公共目录
test.beforeAll(async () => {
  const stamp = Date.now();
  await importCatalog("books", [catalogBook(`${stamp}1`, BOOK, AUTHOR)]);
  await importCatalog("music", [
    catalogAlbum(`${stamp}3`, ALBUM, ARTIST, { descriptors: ["专辑", "LP"] }),
  ]);
});

/** 在标题框里填上名字，点联想底下的“新建《名字》”：书、唱片一开头只出标题，点了它字段才出来，自己填。 */
async function startHandFilling(page: Page, title: string) {
  await page.getByLabel("标题", { exact: true }).fill(title);
  await page
    .getByRole("listbox", { name: "已经录过的" })
    .getByRole("option", { name: `新建《${title}》` })
    .click();
}

/** 在录入表单里新建一个类别，先不加字段。建好之后它就选上了。 */
async function createCategory(page: Page, name: string) {
  await page.getByRole("button", { name: "新建类别" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
}

test("自由添加的藏品，编辑时可以改成标品：从目录里选一个，改挂到它上面", async ({ page }) => {
  const name = `杯子 ${run}`;
  await openForm(page);
  await page.getByLabel("名称").fill(name);
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  const url = page.url();
  // 自由添加的没有类别标签（只看看得见的：表单上自由添加那一格就叫“其他”，那页还隐藏着留在文档里）
  await expect(page.getByText("其他", { exact: true }).filter({ visible: true })).toHaveCount(0);

  await open(page, `${new URL(url).pathname}/edit`);
  await page.getByRole("radio", { name: "书籍" }).click();
  // 书先从目录里找：标题框换成了带联想的，没选中也没点“新建”之前基本信息、版本都不出，也还不能保存
  await expect(page.getByLabel("标题")).toBeVisible();
  await expect(page.getByText("搜到就点一下，资料跟着带出来")).toBeVisible();
  await expect(page.getByLabel("作者")).toHaveCount(0);
  await expect(page.getByLabel("出版社")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "保存修改" })).toBeDisabled();
  // 标品有常用的标签
  await openDetails(page);
  await expect(page.getByRole("button", { name: "添加标签 想读" })).toBeVisible();

  // 从目录里选中一本：这一件改挂到它上面，标题和资料都是目录里的，只能看
  await pickFromCatalog(page, BOOK);
  // 标题是作品卡上的一行字，页面上没有能改它的地方
  await expect(page.locator("form").filter({ visible: true }).getByLabel("标题")).toHaveCount(0);
  await expect(workCard(page).getByText(BOOK, { exact: true })).toBeVisible();
  await expect(workCard(page).getByText("来自公共目录", { exact: false })).toBeVisible();
  await openDetails(page);
  await expect(brought(page, "author")).toContainText(AUTHOR);
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(url);
  await expect(fact(page, AUTHOR)).toBeVisible();
  await expect(page.getByText("书籍", { exact: true }).first()).toBeVisible();

  // 记了作品和版本之后，别的类别都换不了（一个类别一个模板）
  await open(page, `${new URL(url).pathname}/edit`);
  await expect(page.getByRole("radio", { name: "游戏" })).toBeDisabled();
  await expect(page.getByRole("radio", { name: "游戏" })).toHaveAttribute(
    "title",
    /已经按“书籍”记了基本信息和版本/,
  );
  // 选中的那个还是能点的
  await expect(page.getByRole("radio", { name: "书籍" })).toBeEnabled();
});

test("自由添加的藏品，编辑时也能自己填成标品：标题框里点一下，联想底下有“新建”，点了书籍的字段才出来", async ({ page }) => {
  const name = `碟片 ${run}`;
  await openForm(page);
  await page.getByLabel("名称").fill(name);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const url = page.url();

  await open(page, `${new URL(url).pathname}/edit`);
  await page.getByRole("radio", { name: "书籍" }).click();
  // 标题框里是原来的名字。点进去才出联想
  await startHandFilling(page, name);
  await openDetails(page);
  await page.getByLabel("作者").fill("某人");
  await page.getByRole("button", { name: "保存修改" }).click();

  // 还是修改这一件：地址没变，挂上了自己填的作品和版本
  await expect(page).toHaveURL(url);
  await expect(fact(page, "某人")).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的", { exact: false })).toBeVisible();
});

test("编辑一件记着作品和版本的藏品时，新建的类别只进清单，不换过去", async ({ page }) => {
  const category = `黑胶 ${run}`;
  await openForm(page, "category=music");
  await pickFromCatalog(page, ALBUM);
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  const path = new URL(page.url()).pathname;

  await open(page, `${path}/edit`);
  await page.getByRole("button", { name: "新建类别" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(category);
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();

  // 还在唱片上：换不了类别的藏品，新建的那个只进清单，和别的类别一样灰着。目录里带出来的资料都还在（只能看）
  await expect(page.getByRole("radio", { name: "唱片" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: category })).toBeDisabled();
  await openDetails(page);
  await expect(brought(page, "artist")).toContainText(ARTIST);
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.getByText("唱片", { exact: true }).first()).toBeVisible();
  await expect(fact(page, ARTIST)).toBeVisible();
});

test("管理类别：藏起来、放出来、改名，里面有藏品时不能删", async ({ page }) => {
  const name = `杂志 ${run}`;
  const renamed = `期刊 ${run}`;
  const title = `某本杂志 ${run}`;
  await openForm(page);
  await createCategory(page, name);
  // 自己建的类别不连目录：打上名字就能存
  await page.getByLabel("标题").fill(title);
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
