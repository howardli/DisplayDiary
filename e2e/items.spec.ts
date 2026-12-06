import { expect, test, type Page } from "@playwright/test";
import { brought, expectSignedIn, login, logout, open, openDetails, openFilters, openForm, openSharedBox, pickDate, sharedBox } from "./helpers";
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

// 详情页的备注里有这句（备注可以有好几行）
const note = (page: Page, text: string) =>
  page.locator("dl dd").filter({ hasText: text });

// 录入表单里的备注。你手里这一份的事（价格、新旧、放在哪儿）都写在这儿
const notes = (page: Page) => page.getByLabel("备注", { exact: true });

// 等照片都传完：保存按钮可以点了，缩略图换成了服务器上的地址。
async function waitForUploads(page: Page) {
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeEnabled();
  const images = page.locator("ul li img");
  await expect(images.first()).toHaveAttribute("src", /^\/media\//, { timeout: 15000 });
}

test("选了游戏之后必填的只有标题：模板里的字段都是选填的，想填再填", async ({ page }) => {
  await openForm(page);
  await expectSignedIn(page);

  // 表单一打开是自由添加，没有选类别
  await expect(page.getByLabel("名称")).toBeVisible();
  await page.getByRole("radio", { name: "游戏" }).click();
  await expect(page.getByRole("radio", { name: "游戏" })).toHaveAttribute("aria-checked", "true");

  await page.getByLabel("标题").fill(GAME);
  // 选了类别之后，明面上只有标题、入手日期、照片、备注：必须写的只有标题。模板里的字段（平台，连同开发商、
  // 版本名、地区这些）都是选填的，收在“更多信息”里；价格、新旧、放在哪儿写在备注里
  for (const gone of ["价格", "成色", "存放位置"]) {
    await expect(page.getByLabel(gone)).toHaveCount(0);
  }
  for (const optional of ["开发商", "平台", "版本名", "地区"]) {
    await expect(page.getByLabel(optional)).toBeHidden();
  }
  // 形态也收在“更多信息”里，默认是实体
  await expect(page.getByRole("radio", { name: "实体" })).toBeHidden();
  const entry = page.getByText("更多信息", { exact: true }).locator("..");
  await expect(entry).toContainText("开发商");
  await expect(entry).toContainText("形态、平台、版本名");
  // 想填的照着模板填。平台记在版本上，和从目录里选中的游戏是同一个字段，卡片上的小标签、筛选都认它
  await openDetails(page);
  await pickOption(page, "平台", "Switch");
  await pickDate(page, "入手日期", "2026-11-01");
  await notes(page).fill("标准版，港中版\n任天堂开发，2023 年首发\n全新未拆，429 元\n书房 A 架");

  await page.locator("input[type=file]").setInputFiles([photo(0), photo(1), photo(2)]);
  await waitForUploads(page);
  await expect(page.locator("ul li img")).toHaveCount(3);

  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  physicalUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: GAME })).toBeVisible();
  // 形态默认是实体；自己填的平台和目录里的一样，是小标签，详情页上也有单独的一行。没填的开发商没有
  await expect(badge(page, "实体")).toBeVisible();
  await expect(badge(page, "Switch")).toBeVisible();
  await expect(fact(page, "Switch")).toBeVisible();
  await expect(page.locator("dl dt").filter({ hasText: "开发商" })).toHaveCount(0);
  // 备注照写的样子显示，换行也在
  await expect(note(page, "标准版")).toHaveText(
    "标准版，港中版\n任天堂开发，2023 年首发\n全新未拆，429 元\n书房 A 架",
  );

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

  // 藏品出现在共用的测试盒子里，而且有图
  await openSharedBox(page);
  const card = page.getByRole("link", { name: GAME });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute("href", physicalUrl.replace(/^https?:\/\/[^/]+/, ""));
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
});

test("同一个作品再录一个数字版：形态在“更多信息”里改", async ({ page }) => {
  await openForm(page);
  await page.getByRole("radio", { name: "游戏" }).click();
  await page.getByLabel("标题").fill(GAME);

  // 标题联想里能找到刚才的作品。它现在只有一个版本，所以这一行就是那个版本；
  // 想再录一个新版本，点进去之后按“没有我这一版，自己填”
  await page.getByRole("option", { name: /1 个藏品$/ }).click();
  await expect(page.getByText("用的是已经录过的版本")).toBeVisible();
  // 选中的是自己填过的版本：能不能改只看归属，它的资料照常能改，
  // 平台是带着值的输入框，不是只能看的那种
  await openDetails(page);
  await expect(page.getByLabel("平台")).toBeVisible();
  await expect(brought(page, "platform")).toHaveCount(0);

  // 想再录一个新版本，按“没有我这一版，自己填”：新版本是自己的，字段都能填。
  // 形态默认实体，收在“更多信息”里（有能照着填的版本，它自己就摊开着）
  await page.getByRole("button", { name: "没有我这一版，自己填" }).click();
  await expect(page.getByText("下的新版本")).toBeVisible();
  await page.getByRole("radio", { name: "数字" }).click();
  await expect(page.getByRole("radio", { name: "数字" })).toHaveAttribute("aria-checked", "true");
  await pickOption(page, "平台", "Steam");
  // 数字版从前有的“购买的商店”“账号”两项没有了，写在备注里
  for (const gone of ["购买的商店", "账号"]) {
    await expect(page.getByLabel(gone)).toHaveCount(0);
  }
  await notes(page).fill("Steam 上买的，199 元");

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

  // 共用的测试盒子里同一个作品有两张卡片，都有图
  await openSharedBox(page);
  const cards = page.getByRole("link", { name: GAME });
  await expect(cards).toHaveCount(2);
  for (const image of await cards.locator("img").all()) {
    await expect(image).toHaveAttribute("src", /^\/media\//);
  }
});

test("录入时可以选用已经录过的版本", async ({ page }) => {
  await openForm(page);
  await page.getByRole("radio", { name: "游戏" }).click();
  await page.getByLabel("标题").fill(GAME);

  // 这个作品现在有两个版本：联想里只有一行，点进去在卡片里挑
  await page.getByRole("option", { name: /2 个版本/ }).click();
  const chooser = page.getByRole("group", { name: "版本" });
  // 两个已录的版本，外加“没有我这一版，自己填”；目录里的在前、自己填的在后，各带一行小标题
  await expect(chooser.getByRole("button")).toHaveCount(3);
  await expect(chooser.getByText("你填的版本")).toBeVisible();
  await expect(chooser.getByText("目录里的版本")).toHaveCount(0);
  // 自己录的版本填了平台，卡片上就是平台
  await chooser.getByRole("button", { name: "Switch", exact: true }).click();

  await expect(page.getByText("用的是已经录过的版本")).toBeVisible();
  // 选中的是自己填过的版本：资料照常能改，平台是带着值的输入框；没填的版本名也出，空着
  await openDetails(page);
  await expect(page.getByLabel("平台")).toBeVisible();
  await expect(brought(page, "platform")).toHaveCount(0);
  await expect(page.getByLabel("版本名")).toBeVisible();

  await pickDate(page, "入手日期", "2026-11-20");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: GAME })).toBeVisible();

  await openSharedBox(page);
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(3);
});

test("日期是从面板上一层一层选的：可以只选到年或者年月", async ({ page }) => {
  const title = `只选到年份的专辑 ${run}`;
  await openForm(page, "category=music");
  await page.getByLabel("标题").fill(title);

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

  // 再点开，接着往下选日子；选完面板自己收起
  await acquired.click();
  await picker.getByRole("button", { name: "10月", exact: true }).click();
  await picker.getByRole("button", { name: "5", exact: true }).click();
  await expect(acquired).toHaveText("2017-10-05");
  await expect(picker).toBeHidden();

  // 回头换年份：原来选的日子留不住（2023 年没有 2 月 29 日）就去掉
  await pickDate(page, "入手日期", "2024-02-29");
  await acquired.click();
  await picker.getByRole("button", { name: "2024年", exact: true }).click();
  await picker.getByRole("button", { name: "2023", exact: true }).click();
  await expect(acquired).toHaveText("2023-02");
  await page.keyboard.press("Escape");

  // 清除
  await acquired.click();
  await picker.getByRole("button", { name: "清除", exact: true }).click();
  await expect(acquired).toHaveText("选择日期");
  await expect(picker).toBeHidden();

  await pickDate(page, "入手日期", "2017");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 详情页上照选的显示：入手日期只有年
  await expect(fact(page, "2017")).toBeVisible();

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

test("选了类别之后只有名字是必须写的：别的都空着也能存", async ({ page }) => {
  const bare = `只写了名字的游戏 ${run}`;
  await openForm(page);
  await page.getByRole("radio", { name: "游戏" }).click();

  // 名字空着的时候，浏览器自带的必填检查会直接拦住提交，不会发到服务器
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(/\/items\/new/);
  expect(
    await page
      .getByLabel("标题")
      .evaluate(
        (element) => (element as HTMLInputElement).validity.valueMissing,
      ),
  ).toBe(true);

  // 平台、开发商这些从前必填的，现在一个都不用填；入手日期和备注也空着
  await page.getByLabel("标题").fill(bare);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: bare })).toBeVisible();
  await expect(badge(page, "实体")).toBeVisible();
  // 详情页的表里只有形态这一行：没有平台、开发商，入手日期和备注也空着
  await expect(page.locator("dl dt")).toHaveText(["形态"]);

  await open(page, `/?q=${encodeURIComponent(bare)}`);
  await expect(page.getByRole("link", { name: bare, exact: true })).toHaveCount(1);

  // 自由添加也一样：名字空着存不了
  await openForm(page);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(/\/items\/new/);
  expect(
    await page
      .getByLabel("名称")
      .evaluate((element) => (element as HTMLInputElement).validity.valueMissing),
  ).toBe(true);
});

test("不是标品的东西自由添加：起个名字，随手写几句备注，打上标签", async ({ page }) => {
  const name = `木勺 ${run}`;
  await openForm(page);

  // 没有选类别，只要起个名字；入手日期也可以不写。失去日期录入的时候不出
  await expect(page.getByLabel("名称")).toBeVisible();
  await expect(page.getByLabel("入手日期", { exact: true })).toBeVisible();
  await expect(page.getByLabel("失去日期", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "书籍" })).toHaveAttribute("aria-checked", "false");
  await page.getByLabel("名称").fill(name);
  // 备注就在明面上。从前的价格、存放位置、自己补充的信息都没有了，想记什么写什么
  await expect(notes(page)).toBeVisible();
  for (const gone of ["价格", "来源", "存放位置"]) {
    await expect(page.getByLabel(gone)).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "添加一条" })).toHaveCount(0);
  await notes(page).fill("樟木，18 厘米\n80 块钱买的，放在厨房第二个抽屉");

  // 其余的（盒子、标签）收在“更多信息”里，一开始是收着的，入口上写着里面有什么
  const details = page.locator("main").filter({ visible: true }).locator("details");
  await expect(details).not.toHaveAttribute("open");
  await expect(details).toContainText("盒子、标签");
  await expect(details).toContainText("选填");
  await openDetails(page);
  // 自由添加在藏品层没有自带的字段：以前记扫到的条码的那一栏，随着扫码一起去掉了
  await expect(page.getByLabel("条码", { exact: true })).toHaveCount(0);

  // 标签回车分隔，输到一半就点走了也算一个
  const tags = page.getByRole("textbox", { name: "标签" });
  await tags.fill("手作");
  await tags.press("Enter");
  await tags.fill("最爱");
  await notes(page).click();
  await expect(tags).toHaveValue("");
  await expect(page.getByRole("button", { name: "移除标签 手作" })).toBeVisible();

  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  // 备注照写的样子显示，换行也在
  await expect(page.locator("dl").filter({ hasText: "备注" })).toContainText(
    "樟木，18 厘米\n80 块钱买的，放在厨房第二个抽屉",
  );
  // 自由添加的没有类别标签，但有刚才打的标签
  await expect(page.getByRole("link", { name: "手作", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "最爱", exact: true })).toBeVisible();
  // 没有图片的藏品显示占位块，不是空白。页内跳转后上一个页面还会隐藏着，所以只看看得见的那个。
  const visible = page.locator("main").filter({ visible: true });
  await expect(visible).not.toContainText("undefined");
  await expect(visible.locator("img")).toHaveCount(0);

  await openSharedBox(page);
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
  // 条件清掉了，首页回到一格格盒子；卡片在共用的测试盒子里
  await expect(
    page.getByRole("main").getByRole("link", { name: /^测试盒子，/ }),
  ).toBeVisible();
  await openSharedBox(page);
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

  // 自己录的版本是自己的，字段照常能改。平台填过了，所以“更多信息”自己摊开着
  await expect(page.getByLabel("开发商")).toBeVisible();
  await expect(page.getByText("更多信息", { exact: true }).locator("..")).toContainText(
    "形态、平台",
  );
  await expect(notes(page)).toHaveValue(
    "标准版，港中版\n任天堂开发，2023 年首发\n全新未拆，429 元\n书房 A 架",
  );
  await notes(page).fill(
    "标准版，港中版\n任天堂开发，2023 年首发\n近全新，500 元出给了朋友\n书房 A 架",
  );
  // 是从详情页点“编辑”跳过来的，详情页还隐藏着，所以只数看得见的表单里的
  await expect(page.locator("form").filter({ visible: true }).locator("ul li img")).toHaveCount(3);
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(physicalUrl);
  await expect(note(page, "500 元出给了朋友")).toBeVisible();
  // 编辑不会弄丢照片
  await expect(page.getByRole("button", { name: /^第 \d+ 张$/ })).toHaveCount(3);
});

test("删除藏品要确认，删除后网格里没有了", async ({ page }) => {
  // 这件藏品在共用的测试盒子里：删掉以后回到那个盒子
  const box = `/boxes/${await sharedBox(page)}`;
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

  await expect(page).toHaveURL((url) => url.pathname === box);
  await openSharedBox(page);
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

test("编辑时能换成别的版本：藏品改挂在它下面，换走的版本没人用了就删掉", async ({ page }) => {
  // 放在最后：换走以后数字版就没了，前面的“搜索和筛选”“删除藏品”还要用它。
  // 数字版那一件删掉的时候，它空出来的版本跟着删了：这个东西现在只有 Switch 一个版本、两件藏品。
  // 照前面那样再填一个自己的数字版（Steam），录一件挂在它下面
  await openForm(page);
  await page.getByRole("radio", { name: "游戏" }).click();
  await page.getByLabel("标题").fill(GAME);
  await page.getByRole("option", { name: /2 个藏品$/ }).click();
  await page.getByRole("button", { name: "没有我这一版，自己填" }).click();
  await page.getByRole("radio", { name: "数字" }).click();
  await pickOption(page, "平台", "Steam");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const itemUrl = page.url();

  // 这一件挂在数字版上（Steam）。这个东西现在有两个版本，都是自己填的
  await open(page, `${new URL(itemUrl).pathname}/edit`);
  const row = () => page.getByText("挂的是这个版本").locator("..");
  await expect(row()).toContainText("Steam");

  // 换到同一样东西下的别的版本：这里只列现成的，不出“自己填”；挑好之前不能保存
  await page.getByRole("button", { name: "换成别的版本" }).click();
  const chooser = page.getByRole("group", { name: "版本" });
  await expect(chooser.getByText("你填的版本")).toBeVisible();
  await expect(chooser.getByRole("button", { name: "Switch", exact: true })).toBeVisible();
  await expect(chooser.getByRole("button", { name: "没有我这一版，自己填" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "保存修改" })).toBeDisabled();

  // 不换了就原样回去
  await page.getByRole("button", { name: "不换了" }).click();
  await expect(row()).toContainText("Steam");

  // 真的换：挂到 Switch 那个版本上
  await page.getByRole("button", { name: "换成别的版本" }).click();
  await chooser.getByRole("button", { name: "Switch", exact: true }).click();
  await expect(row()).toContainText("Switch");
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(itemUrl);
  await expect(badge(page, "Switch")).toBeVisible();
  await expect(badge(page, "数字")).toHaveCount(0);
  // Switch 那个版本上原来有两件，现在三件
  await expect(page.getByText("还有 2 个藏品用的是同一个版本", { exact: false })).toBeVisible();

  // 数字版换走了，没有藏品在用，跟着删了：这样东西名下只剩 Switch 一个版本
  await openForm(page);
  await page.getByRole("radio", { name: "游戏" }).click();
  await page.getByLabel("标题").fill(GAME);
  await expect(page.getByRole("option", { name: /3 个藏品$/ })).toHaveCount(1);
  await expect(page.getByRole("option", { name: /个版本/ })).toHaveCount(0);
});
