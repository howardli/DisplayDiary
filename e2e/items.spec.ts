import { expect, test, type Page } from "@playwright/test";
import { expectSignedIn, login, logout, open, openDetails, openFilters, pickDate } from "./helpers";
import { photo } from "./images";

// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const run = Date.now().toString(36);
const GAME = `塞尔达传说 测试 ${run}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

let physicalUrl = "";
let digitalUrl = "";

test.beforeEach(async ({ page }) => {
  await login(page);
});

test.afterEach(async ({ page }) => {
  // 页面可能已经跳走了，退出按钮不一定还在，找不到就跳过
  const logoutButton = page.getByRole("button", { name: "退出登录" });
  if (await logoutButton.isVisible().catch(() => false)) await logout(page);
});

// 多选字段是一个弹出来的列表，选完按 Esc 收起。
async function pickOption(page: Page, field: string, option: string) {
  await page.getByRole("button", { name: field, exact: true }).click();
  // 原生的下拉框里也有同名的选项，所以限定到弹出来的列表里
  await page
    .locator("[data-slot=command-item]")
    .filter({ hasText: new RegExp(`^${option}$`) })
    .click();
  await page.keyboard.press("Escape");
}

// 详情页标题下面的标签
const badge = (page: Page, text: string) =>
  page.locator("[data-slot=badge]").filter({ hasText: new RegExp(`^${text}$`) });

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

// 等照片都传完：保存按钮可以点了，缩略图换成了服务器上的地址。
async function waitForUploads(page: Page) {
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeEnabled();
  const images = page.locator("ul li img");
  await expect(images.first()).toHaveAttribute("src", /^\/media\//, { timeout: 15000 });
}

test("录入一个带三张照片的实体游戏", async ({ page }) => {
  await open(page, "/items/new");
  await expectSignedIn(page);

  // 表单一打开是自由添加，没有选类别；选了“游戏”之后实体是默认选好的
  await expect(page.getByLabel("名称")).toBeVisible();
  await page.getByRole("radio", { name: "游戏" }).click();
  await expect(page.getByRole("radio", { name: "游戏" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "实体" })).toHaveAttribute("aria-checked", "true");

  await page.getByLabel("标题").fill(GAME);
  // 选填的收在“更多信息”里，点开再填
  await openDetails(page);
  await page.getByLabel("开发商").fill("Nintendo");
  await page.getByLabel("首发年份").fill("2023");
  await pickOption(page, "平台", "Switch");
  await page.getByLabel("版本名").fill("标准版");
  await page.getByLabel("地区").selectOption("hk-zh");
  await page.getByLabel("成色").selectOption("sealed");
  await pickDate(page, "入手日期", "2026-11-01");
  await page.getByLabel("价格").fill("429");
  await page.getByLabel("存放位置").fill("书房 A 架");

  await page.locator("input[type=file]").setInputFiles([photo(0), photo(1), photo(2)]);
  await waitForUploads(page);
  await expect(page.locator("ul li img")).toHaveCount(3);

  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  physicalUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: GAME })).toBeVisible();
  await expect(badge(page, "Switch")).toBeVisible();
  await expect(page.getByText("标准版", { exact: true })).toBeVisible();
  await expect(badge(page, "实体")).toBeVisible();

  // 三层的信息分开显示
  await expect(fact(page, "Nintendo")).toBeVisible();
  await expect(fact(page, "港中版")).toBeVisible();
  await expect(fact(page, "¥ 429")).toBeVisible();
  await expect(fact(page, "书房 A 架")).toBeVisible();

  // 三张照片都在，大图用的是服务器处理过的图片
  await expect(page.getByRole("button", { name: /^第 \d+ 张$/ })).toHaveCount(3);
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);

  // 点开能一张张翻
  await page.locator("main img").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("1 / 3")).toBeVisible();
  await page.getByRole("button", { name: "下一张" }).click();
  await expect(page.getByRole("dialog").getByText("2 / 3")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  // 网格里出现了它，而且有图
  await open(page, "/");
  const card = page.getByRole("link", { name: GAME });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute("href", physicalUrl.replace(/^https?:\/\/[^/]+/, ""));
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
  await expect(card.getByText("标准版 · 港中版")).toBeVisible();
});

test("同一个作品再录一个 Steam 数字版", async ({ page }) => {
  await open(page, "/items/new");
  await page.getByRole("radio", { name: "游戏" }).click();
  await page.getByLabel("标题").fill(GAME);

  // 标题联想里能找到刚才的作品。它现在只有一个版本，所以这一行就是那个版本；
  // 想再录一个新版本，点进去之后按“自己填一个新版本”
  await page.getByRole("option", { name: /1 个藏品$/ }).click();
  await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText("Switch");
  await page.getByRole("button", { name: "自己填一个新版本" }).click();
  await expect(page.getByText("下的新版本")).toBeVisible();

  await page.getByRole("radio", { name: "数字" }).click();
  await pickOption(page, "平台", "Steam");
  await openDetails(page);
  await page.getByLabel("版本名").fill("终极版");
  await page.getByLabel("购买的商店").selectOption("steam");
  await page.getByLabel("价格").fill("199");

  // 数字版没有照片，传的是版本封面
  await expect(page.getByText("照片", { exact: true })).toHaveCount(0);
  await page.locator("input[type=file]").setInputFiles(photo(3));
  await waitForUploads(page);

  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  digitalUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: GAME })).toBeVisible();
  await expect(badge(page, "数字")).toBeVisible();
  await expect(badge(page, "Steam")).toBeVisible();
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);

  // 网格里同一个作品有两张卡片，都有图
  await open(page, "/");
  const cards = page.getByRole("link", { name: GAME });
  await expect(cards).toHaveCount(2);
  for (const image of await cards.locator("img").all()) {
    await expect(image).toHaveAttribute("src", /^\/media\//);
  }
});

test("录入时可以选用已经录过的版本", async ({ page }) => {
  await open(page, "/items/new");
  await page.getByRole("radio", { name: "游戏" }).click();
  await page.getByLabel("标题").fill(GAME);

  // 这个作品现在有两个版本：联想里只有一行，点进去在卡片里挑
  await page.getByRole("option", { name: /2 个版本/ }).click();
  const chooser = page.getByRole("group", { name: "版本" });
  // 两个已录的版本，外加“自己填一个新版本”
  await expect(chooser.getByRole("button")).toHaveCount(3);
  await chooser.getByRole("button", { name: "Switch · 标准版 · 港中版" }).click();

  await expect(page.getByText("用的是已经录过的版本")).toBeVisible();
  // 选了已有版本之后就不用再填版本的信息了
  await expect(page.getByLabel("版本名")).toHaveCount(0);

  await pickDate(page, "入手日期", "2026-11-20");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: GAME })).toBeVisible();

  await open(page, "/");
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(3);
});

test("日期是从面板上一层一层选的：可以只选到年或者年月", async ({ page }) => {
  const title = `只选到年份的专辑 ${run}`;
  await open(page, "/items/new?category=music");
  await page.getByLabel("标题").fill(title);
  await page.getByLabel("艺术家").fill("某人");
  await page.getByLabel("媒体格式").selectOption("cd");

  // 入手日期就在名字下面，是一个按钮，不能打字；什么都不选也能存
  const acquired = page.getByLabel("入手日期", { exact: true });
  await expect(acquired).toHaveText("选择日期");
  await acquired.click();
  const picker = page.getByRole("dialog", { name: "选择日期" }).filter({ visible: true });
  // 先选年：一选上就写进去了
  await picker.getByRole("button", { name: "2017", exact: true }).click();
  await expect(acquired).toHaveText("2017");
  // 选完年自动进到月份。到这儿停下（点别处收起）就是只要年份
  await expect(picker.getByText("选择月份")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(acquired).toHaveText("2017");

  // 失去日期录入的时候不出：东西刚到手，谈不上失去
  await expect(page.getByLabel("失去日期", { exact: true })).toHaveCount(0);

  // 模板里的日期（发行日期）收在“更多信息”里，一样从面板上选。只选到年月
  await openDetails(page);
  const released = page.getByLabel("发行日期", { exact: true });
  await pickDate(page, "发行日期", "2008-10");
  await expect(released).toHaveText("2008-10");

  // 再点开，接着往下选日子；选完面板自己收起
  await released.click();
  await picker.getByRole("button", { name: "5", exact: true }).click();
  await expect(released).toHaveText("2008-10-05");
  await expect(picker).toBeHidden();

  // 回头换年份：原来选的日子留不住（2023 年没有 2 月 29 日）就去掉
  await pickDate(page, "发行日期", "2024-02-29");
  await released.click();
  await picker.getByRole("button", { name: "2024年", exact: true }).click();
  await picker.getByRole("button", { name: "2023", exact: true }).click();
  await expect(released).toHaveText("2023-02");
  await page.keyboard.press("Escape");

  // 年份一页二十年，往早的翻页能翻到很早的年代
  await pickDate(page, "发行日期", "1989-11-09");
  await expect(released).toHaveText("1989-11-09");

  // 清除
  await released.click();
  await picker.getByRole("button", { name: "清除", exact: true }).click();
  await expect(released).toHaveText("选择日期");
  await expect(picker).toBeHidden();

  // “更多信息”收着的时候，里面有写得不对的（比如价格不是数字），入口上会写
  await pickDate(page, "发行日期", "2024");
  await page.getByLabel("价格").fill("abc");
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeDisabled();
  const entry = page.getByText("更多信息", { exact: true });
  await entry.click();
  await expect(page.getByText("有写得不对的地方")).toBeVisible();
  await expect(page.getByLabel("价格")).toBeHidden();
  await entry.click();
  await page.getByLabel("价格").fill("");

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 详情页上照选的显示：入手日期只有年，发行日期也只有年
  await expect(fact(page, "2017")).toBeVisible();
  await expect(fact(page, "2024")).toBeVisible();

  // 编辑的时候失去日期才出现，在入手日期旁边。只选到年月
  await page.getByRole("link", { name: "编辑" }).click();
  await expect(page.getByLabel("失去日期", { exact: true })).toHaveText("选择日期");
  await pickDate(page, "失去日期", "2025-03");
  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.locator("dl").filter({ hasText: "失去日期" })).toContainText("2025-03");
  // 标题下面就标着已经不在手里了
  await expect(page.getByText("已失去 2025-03")).toBeVisible();

  // 首页的卡片上一眼能看出来：灰掉的封面，左上角写着“已失去 2025”
  await open(page, `/?q=${encodeURIComponent(title)}`);
  const card = page.getByRole("link", { name: title, exact: true });
  await expect(card).toContainText("已失去 2025");
  await expect(card.locator("img, .font-serif.text-5xl").first()).toHaveClass(/grayscale|opacity-40/);
});

test("必填项没填时会指出来", async ({ page }) => {
  await open(page, "/items/new");
  await page.getByRole("radio", { name: "游戏" }).click();
  await page.getByLabel("标题").fill(`${GAME} 缺平台`);
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page.getByText("平台是必填的")).toBeVisible();
  await expect(page).toHaveURL(/\/items\/new/);

  // 名字空着的时候，浏览器自带的必填检查会直接拦住提交，不会发到服务器
  await open(page, "/items/new");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(/\/items\/new/);
  expect(
    await page
      .getByLabel("名称")
      .evaluate((element) => (element as HTMLInputElement).validity.valueMissing),
  ).toBe(true);
});

test("不是标品的东西自由添加：起个名字，随意写几条名称和值，打上标签", async ({ page }) => {
  const name = `木勺 ${run}`;
  await open(page, "/items/new");

  // 没有选类别，只要起个名字；入手日期也可以不写。失去日期录入的时候不出
  await expect(page.getByLabel("名称")).toBeVisible();
  await expect(page.getByLabel("入手日期", { exact: true })).toBeVisible();
  await expect(page.getByLabel("失去日期", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "书籍" })).toHaveAttribute("aria-checked", "false");
  await page.getByLabel("名称").fill(name);
  // 其余的都收在“更多信息”里，一开始是收着的，入口上写着里面有什么
  const details = page.locator("main").filter({ visible: true }).locator("details");
  await expect(details).not.toHaveAttribute("open");
  await expect(details).toContainText("价格");
  await expect(details).toContainText("选填");
  await openDetails(page);
  await expect(page.getByLabel("价格")).toBeVisible();
  await page.getByRole("button", { name: "添加一条" }).click();
  await page.getByLabel("第 1 条的名称").fill("材质");
  await page.getByLabel("第 1 条的内容").fill("樟木");
  await page.getByLabel("价格").fill("abc");

  // 价格不是数字，不让保存
  await expect(page.getByText("价格要是数字")).toBeVisible();
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeDisabled();

  // 标签回车分隔，输到一半就点走了也算一个
  const tags = page.getByRole("textbox", { name: "标签" });
  await tags.fill("手作");
  await tags.press("Enter");
  await tags.fill("最爱");
  await page.getByLabel("备注").click();
  await expect(tags).toHaveValue("");
  await expect(page.getByRole("button", { name: "移除标签 手作" })).toBeVisible();

  await page.getByLabel("价格").fill("80");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  // 名称在左边一列，内容在右边一列
  await expect(page.locator("dl").filter({ hasText: "材质" })).toBeVisible();
  await expect(fact(page, "樟木")).toBeVisible();
  // 自由添加的没有类别标签，但有刚才打的标签
  await expect(page.getByRole("link", { name: "手作", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "最爱", exact: true })).toBeVisible();
  // 没有图片的藏品显示占位块，不是空白。页内跳转后上一个页面还会隐藏着，所以只看看得见的那个。
  const visible = page.locator("main").filter({ visible: true });
  await expect(visible).not.toContainText("undefined");
  await expect(visible.locator("img")).toHaveCount(0);

  await open(page, "/");
  await expect(page.getByRole("link", { name })).toHaveCount(1);

  // 点标签到首页，按标签筛选
  await open(page, `/?tag=${encodeURIComponent("手作")}`);
  await expect(page.getByRole("link", { name })).toHaveCount(1);
  // 标签这个条件在筛选面板里
  await openFilters(page);
  await expect(page.getByRole("combobox", { name: "标签" })).toHaveValue("手作");
  await open(page, `/?tag=${encodeURIComponent("最爱")}`);
  await expect(page.getByRole("link", { name })).toHaveCount(1);
  await open(page, "/?tag=没有这个标签xyz");
  await expect(page.getByText("没有符合条件的藏品")).toBeVisible();
});

test("搜索和筛选", async ({ page }) => {
  // 标题的一部分就能搜到，中文也可以
  await open(page, `/?q=${encodeURIComponent(`测试 ${run}`)}`);
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(3);

  await open(page, "/?q=绝对不存在的藏品xyz");
  await expect(page.getByText("没有符合条件的藏品")).toBeVisible();

  // 按形态筛选
  await open(page, `/?q=${encodeURIComponent(GAME)}&format=digital`);
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(1);
  await open(page, `/?q=${encodeURIComponent(GAME)}&format=physical`);
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(2);

  // 在筛选面板里改条件。面板开着的时候改，列表在后面即时刷新，面板上写着剩几件
  await open(page, "/");
  await page.getByRole("searchbox").fill(GAME);
  await expect(page).toHaveURL((url) => new URL(url).searchParams.get("q") === GAME);
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(3);
  await openFilters(page);
  const sheet = page.getByRole("dialog", { name: "筛选" });
  await page.getByRole("combobox", { name: "类别" }).selectOption("game");
  await expect(sheet).toContainText("共 3 件");
  await page.getByRole("combobox", { name: "平台" }).selectOption("steam");
  await expect(sheet).toContainText("共 1 件");
  // “清除筛选”会顺手把面板收起来
  await sheet.getByRole("link", { name: "清除筛选" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(3);

  // 收起面板之后，选了的条件列在搜索框下面，点一下就能去掉
  await open(page, "/?category=game");
  await expect(page.getByRole("button", { name: "去掉「游戏」" })).toBeVisible();
  await page.getByRole("button", { name: "去掉「游戏」" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("陈列架用同样的卡片排在搁板上", async ({ page }) => {
  await open(page, "/shelf");
  await expect(page.getByRole("heading", { level: 1, name: "陈列架" })).toBeVisible();
  // 最近录的那个没有照片，所以找一张带图的
  const card = page
    .getByRole("link", { name: GAME })
    .filter({ has: page.locator("img") })
    .first();
  await expect(card).toBeVisible();
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
});

test("编辑藏品", async ({ page }) => {
  await open(page, physicalUrl);
  await page.getByRole("link", { name: "编辑" }).click();

  // 选填的填过了，所以“更多信息”自己就摊开着
  await expect(page.getByText("已填", { exact: false })).toHaveCount(0);
  await expect(page.getByLabel("价格")).toHaveValue("429");
  await page.getByLabel("价格").fill("500");
  await page.getByLabel("版本名").fill("豪华版");
  // 是从详情页点“编辑”跳过来的，详情页还隐藏着，所以只数看得见的表单里的
  await expect(page.locator("form").filter({ visible: true }).locator("ul li img")).toHaveCount(3);
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(physicalUrl);
  await expect(fact(page, "¥ 500")).toBeVisible();
  await expect(page.getByText("豪华版", { exact: true })).toBeVisible();
  // 编辑不会弄丢照片
  await expect(page.getByRole("button", { name: /^第 \d+ 张$/ })).toHaveCount(3);
});

test("删除藏品要确认，删除后网格里没有了", async ({ page }) => {
  await open(page, digitalUrl);
  const cover = page.locator("main img").first();
  const coverSrc = await cover.getAttribute("src");
  expect(coverSrc).toMatch(/^\/media\//);

  await page.getByRole("button", { name: "删除" }).click();

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(GAME);
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(digitalUrl);

  await page.getByRole("button", { name: "删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(2);

  // 删掉的藏品打不开了，它用过的图片也读不到了
  await open(page, digitalUrl);
  await expect(page.getByText("没有找到这个页面")).toBeVisible();
  expect(coverSrc).not.toBeNull();
  const image = await page.request.get(coverSrc ?? "");
  expect(image.status()).toBe(404);
});

test("上传不是图片的文件会被拒绝", async ({ page }) => {
  // 用页面的登录状态发请求
  const response = await page.request.post("/api/upload", {
    multipart: {
      file: { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("只是一段文字") },
    },
  });
  expect(response.status()).toBe(415);
});
