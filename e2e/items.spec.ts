import { expect, test, type Page } from "./test";
import {
  brought,
  editingVersion,
  escapeRegExp,
  existingVersion,
  expectSignedIn,
  fact,
  open,
  openDetails,
  openFilters,
  openForm,
  openSharedBox,
  pickDate,
  sharedBox,
  waitForUploads,
  workCard,
} from "./helpers";
import { catalogGame, importCatalog } from "./fixtures";
import { photo } from "./images";

// 书、唱片、游戏先从公共目录里找，找不到再自己填（见 src/components/item-form/form-layout.ts 的 pickFirst）：
// 这里的游戏先走真实的导入脚本进公共目录，用例先从目录里选它，再试自己填的那几条路。
// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const stamp = Date.now();
const run = stamp.toString(36);
const GAME = `塞尔达传说 测试 ${run}`;
// 另一个游戏，只有一个版本：试“没有我这一版，自己填”和绕开目录的“新建”
const OTHER = `马力欧 测试 ${run}`;
const DEVELOPER = `测试开发商 ${run}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

let physicalUrl = "";
let digitalUrl = "";

test.beforeAll(async () => {
  // 同一个游戏在两个平台上，一个平台一个版本。电脑上的那个不替人选形态
  await importCatalog("games", [
    catalogGame(`${stamp}0`, GAME, "Nintendo Switch", {
      releaseDate: "2023-05-12",
      developer: DEVELOPER,
      publisher: "测试发行商",
      ratingCount: 100,
    }),
    catalogGame(`${stamp}1`, GAME, "Windows", {
      releaseDate: "2024-06-01",
      developer: DEVELOPER,
      publisher: "测试发行商",
      ratingCount: 50,
    }),
    catalogGame(`${stamp}2`, OTHER, "Nintendo Switch", {
      releaseDate: "2021-02-12",
      developer: DEVELOPER,
      publisher: "测试发行商",
      ratingCount: 80,
    }),
  ]);
});

// 详情页标题下面的标签
const badge = (page: Page, text: string) =>
  page.locator("[data-slot=badge]").filter({ hasText: new RegExp(`^${text}$`) });

// 详情页的备注里有这句（备注可以有好几行）。只看看得见的那个：编辑页存完之后还隐藏着留在文档里
const note = (page: Page, text: string) =>
  page.locator("dl dd").filter({ visible: true }).filter({ hasText: text });

// 录入表单里的备注。你手里这一份的事（价格、新旧、放在哪儿）都写在这儿
const notes = (page: Page) => page.getByLabel("备注", { exact: true });

// 标题输入框底下的联想列表，和里面这个游戏的那一行（一个作品一行，上面写着它有几个版本）
const list = (page: Page) => page.getByRole("listbox", { name: "已经录过的" });
const gameRow = (page: Page) =>
  list(page).getByRole("option", { name: new RegExp(`^${GAME} .*\\d+ 个版本`) });
// 联想底下的“新建《X》”：一直有，目录里有的也能从这儿绕开自己填。
// 已经有同名的了时，最底下那一行是“给《X》加一个自己的版本”，“新建”在它上面，写着“不是它？新建《X》”
const createRow = (page: Page, keyword: string) =>
  list(page).getByRole("button", { name: new RegExp(`^(不是它？)?新建《${escapeRegExp(keyword)}》`) });
const addVersionRow = (page: Page, keyword: string) =>
  list(page).getByRole("option", { name: `给《${keyword}》加一个自己的版本` });

// 进了表单之后“你手里的是哪一个？”那一片，和其中的一个版本
const chooser = (page: Page) => page.getByRole("group", { name: "版本" });
const version = (page: Page, text: string) =>
  chooser(page).getByRole("button", { name: text, exact: true });

const save = (page: Page) => page.getByRole("button", { name: "保存", exact: true });

// 表单上能打字、能选的东西（藏起来的和选照片的输入框不算），用来数明面上一共让人面对几项
const typing = (page: Page) =>
  page.locator("main input:not([type=hidden]):not([type=file]), main textarea, main select").filter({ visible: true });

/** 照着电脑上的版本填一个数字版：录一件挂在它下面，上传的图是版本的封面。 */
async function saveDigitalCopy(page: Page) {
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(GAME);
  await gameRow(page).click();
  await version(page, "PC").click();
  await openDetails(page);
  await page.getByRole("radio", { name: "数字" }).click();
  await page.locator("input[type=file]").setInputFiles(photo(3));
  await waitForUploads(page);
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);
}

test("游戏先从目录里找：选中之后必填的都填好了，模板里的字段带着值、只能看", async ({ page }) => {
  await openForm(page);
  await expectSignedIn(page);

  // 表单一打开是自由添加，没有选类别
  await expect(page.getByLabel("名称")).toBeVisible();
  await page.getByRole("radio", { name: "游戏" }).click();
  await expect(page.getByRole("radio", { name: "游戏" })).toHaveAttribute("aria-checked", "true");

  // 一开头只出标题，先从目录里找，一句话交代清楚两条路。没选中也没点“新建”时基本信息、版本、形态都不出，也还不能保存
  await expect(page.getByLabel("标题")).toBeVisible();
  await expect(
    page.getByText("搜到就点一下，资料跟着带出来；目录里没有的，点“新建”自己填。"),
  ).toBeVisible();
  // 这时页面上能打字的只有标题框和备注（照片和“更多信息”都是想填再填）：没有一整屏等着填的字段
  await expect(typing(page)).toHaveCount(2);
  await expect(typing(page).and(page.getByLabel("标题"))).toHaveCount(1);
  await expect(save(page)).toBeDisabled();
  await expect(page.getByText("先选一个，或者点“新建”自己填")).toBeVisible();
  // 价格、新旧、放在位置这些从前各占一项的字段没有了，写在备注里
  for (const gone of ["价格", "成色", "存放位置", "开发商", "平台", "版本名", "地区"]) {
    await expect(page.getByLabel(gone)).toHaveCount(0);
  }
  const entry = page.getByText("更多信息", { exact: true }).locator("..");
  await expect(entry).not.toContainText("开发商");
  await expect(entry).not.toContainText("形态");

  await page.getByLabel("标题").fill(GAME);
  // 联想里这个游戏占一行。最底下是“给它加一个自己的版本”，上面一行是“不是它？新建”：目录里有的也能从这儿绕开自己填
  await expect(gameRow(page)).toContainText("2 个版本");
  await expect(addVersionRow(page, GAME)).toBeVisible();
  await expect(createRow(page, GAME)).toBeVisible();
  await gameRow(page).click();

  // 每个平台一张卡片，最后一格是“没有我这一版，自己填”
  await expect(chooser(page).getByText("目录里的版本")).toBeVisible();
  await expect(chooser(page).getByRole("button")).toHaveCount(3);
  await expect(chooser(page).getByRole("button", { name: "没有我这一版，自己填" })).toBeVisible();
  await version(page, "Switch").click();

  // 开发商、平台、发行日期和形态都是目录里的，不用自己填：同一套字段，带着值，只能看，收在“更多信息”里。
  // 选中了之后明面上只有一张作品卡、照片和备注：必填的只有标题（已经在卡片上），其余想填再填
  await expect(existingVersion(page)).toContainText("Switch");
  await expect(page.getByRole("textbox", { name: "开发商" })).toHaveCount(0);
  const details = page.locator("main details").filter({ visible: true });
  await expect(details).not.toHaveAttribute("open");
  await expect(details).toContainText("入手日期、形态、盒子、标签");
  await expect(details.getByText("选填", { exact: true })).toBeVisible();
  // 标题收进了作品卡、不出输入框了：明面上能打字的只有备注一个
  await expect(typing(page)).toHaveCount(1);
  await expect(typing(page).and(page.getByLabel("备注", { exact: true }))).toHaveCount(1);
  await openDetails(page);
  await expect(brought(page, "developer")).toContainText(DEVELOPER);
  await expect(brought(page, "platform")).toContainText("Switch");
  await expect(page.getByLabel("开发商")).toHaveCount(0);
  await expect(page.getByLabel("平台")).toHaveCount(0);
  await pickDate(page, "入手日期", "2026-11-01");
  await notes(page).fill("标准版，港中版\n2023 年首发\n全新未拆，429 元\n书房 A 架");

  await page.locator("input[type=file]").setInputFiles([photo(0), photo(1), photo(2)]);
  await waitForUploads(page);
  await expect(page.locator("ul li img")).toHaveCount(3);

  await save(page).click();

  await expect(page).toHaveURL(ITEM_URL);
  physicalUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: GAME })).toBeVisible();
  // 主机上的版本是实体的；平台是小标签，详情页上也有单独的一行
  await expect(badge(page, "实体")).toBeVisible();
  await expect(badge(page, "Switch")).toBeVisible();
  await expect(fact(page, "Switch")).toBeVisible();
  await expect(fact(page, DEVELOPER)).toBeVisible();
  // 备注照写的样子显示，换行也在
  await expect(note(page, "标准版")).toHaveText(
    "标准版，港中版\n2023 年首发\n全新未拆，429 元\n书房 A 架",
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

test("同一个游戏再录一个数字版：电脑上的版本没替人选形态，在“更多信息”里选，其余资料照它的", async ({
  page,
}) => {
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(GAME);
  await gameRow(page).click();
  await version(page, "PC").click();
  await expect(existingVersion(page)).toContainText("PC");

  // 电脑上的版本没带形态：那一排两个都不选也能存。选了就是照着它填一个自己的版本，只改形态：
  // 资料都带过来了，它是自己填的版本，照常能改；它也就是能照着填的那一个
  await openDetails(page);
  const shape = page.getByRole("radiogroup", { name: "形态" });
  await expect(shape.getByRole("radio", { name: "实体" })).not.toBeChecked();
  await expect(shape.getByRole("radio", { name: "数字" })).toBeEnabled();
  await shape.getByRole("radio", { name: "数字" }).click();
  await expect(shape.getByRole("radio", { name: "数字" })).toBeChecked();
  // 版本那一行换了一句：现在是《它》下的新版本
  await expect(existingVersion(page)).toHaveCount(0);
  await expect(page.getByText(`这是《${GAME}》下的新版本，和它别的版本不必一样。`)).toBeVisible();
  await expect(page.getByLabel("照着哪一个填")).toBeVisible();
  // 平台、发行商是从它那儿带过来的，是带着值的输入框
  await expect(page.getByLabel("平台")).toBeVisible();
  await expect(page.getByLabel("发行商", { exact: true })).toHaveValue("测试发行商");
  await expect(brought(page, "publisher")).toHaveCount(0);

  // 数字版没有照片，传的是版本封面。数字版从前有的“购买的商店”“账号”两项没有了，写在备注里
  await expect(page.getByText("照片", { exact: true })).toHaveCount(0);
  for (const gone of ["购买的商店", "账号"]) {
    await expect(page.getByLabel(gone)).toHaveCount(0);
  }
  await notes(page).fill("Steam 上买的，199 元");
  await page.locator("input[type=file]").setInputFiles(photo(3));
  await waitForUploads(page);

  await save(page).click();

  await expect(page).toHaveURL(ITEM_URL);
  digitalUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: GAME })).toBeVisible();
  await expect(badge(page, "数字")).toBeVisible();
  await expect(badge(page, "PC")).toBeVisible();
  // 详情页上：来源写着版本是自己填的，东西是目录里的
  await expect(page.getByText("版本资料是你自己填的")).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的")).toHaveCount(0);
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);

  // 共用的测试盒子里同一个游戏有两张卡片，都有图
  await openSharedBox(page);
  const cards = page.getByRole("link", { name: GAME });
  await expect(cards).toHaveCount(2);
  for (const image of await cards.locator("img").all()) {
    await expect(image).toHaveAttribute("src", /^\/media\//);
  }
});

test("录入时可以选用录过的版本；挑版本的地方有“没有我这一版，自己填”", async ({ page }) => {
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(GAME);

  // 这个游戏现在有三个版本：目录里的两个，自己照着填的一个。联想里还是一行，点进去在卡片里挑
  await expect(gameRow(page)).toContainText("3 个版本");
  await gameRow(page).click();
  // 目录里的在前、自己填的在后，各带一行小标题；最后一格是“没有我这一版，自己填”
  await expect(chooser(page).getByRole("button")).toHaveCount(4);
  await expect(chooser(page).getByText("目录里的版本")).toBeVisible();
  await expect(chooser(page).getByText("你填的版本")).toBeVisible();
  await expect(chooser(page).getByRole("button", { name: "没有我这一版，自己填" })).toBeVisible();
  // 自己填的版本记了平台 PC，卡片上就是平台
  await expect(chooser(page).getByText("PC", { exact: true })).toHaveCount(2);
  await version(page, "Switch").click();

  await expect(existingVersion(page)).toContainText("Switch");
  // 目录里的版本只能看
  await openDetails(page);
  await expect(brought(page, "platform")).toContainText("Switch");
  await expect(page.getByLabel("平台")).toHaveCount(0);
  // 它有好几个版本：想换就回到挑版本的那一步，入口就在卡片上版本的那一行里
  await expect(existingVersion(page).getByRole("button", { name: "换一个版本" })).toBeVisible();

  await pickDate(page, "入手日期", "2026-11-20");
  await save(page).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: GAME })).toBeVisible();

  await openSharedBox(page);
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(3);
});

test("日期是从面板上一层一层选的：可以只选到年或者年月", async ({ page }) => {
  const title = `只选到年份的东西 ${run}`;
  await openForm(page);
  await page.getByLabel("名称").fill(title);

  // 入手日期收在“更多信息”里，是一个按钮，不能打字；什么都不选也能存
  await openDetails(page);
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
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 详情页上照选的显示：入手日期只有年
  await expect(fact(page, "2017")).toBeVisible();

  // 编辑的时候失去日期才出现，在入手日期旁边。只选到年月。
  // “更多信息”还是收着的，入口上写着填过的入手日期和只在编辑时才有的失去日期，右边标着已经填了几项
  await page.getByRole("link", { name: "编辑" }).click();
  const editDetails = page.locator("main details").filter({ visible: true });
  await expect(editDetails).not.toHaveAttribute("open");
  await expect(editDetails).toContainText("入手日期、失去日期、盒子、标签");
  await expect(editDetails.getByText("已填 1 项", { exact: true })).toBeVisible();
  await openDetails(page);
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

test("目录里没有的游戏也能自己填：点联想底下的“新建”，用的还是游戏的模板；不点它存不了", async ({ page }) => {
  const bare = `目录里没有的游戏 ${run}`;
  await openForm(page);
  await page.getByRole("radio", { name: "游戏" }).click();

  // 名字空着的时候是必填的
  expect(
    await page
      .getByLabel("标题")
      .evaluate(
        (element) => (element as HTMLInputElement).validity.valueMissing,
      ),
  ).toBe(true);

  // 目录里没有：联想里只有最底下那一行“新建”。没点它之前字段都不出，保存是灰的
  await page.getByLabel("标题").fill(bare);
  await expect(createRow(page, bare)).toBeVisible();
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await expect(save(page)).toBeDisabled();
  await expect(page.getByLabel("开发商")).toHaveCount(0);

  // 点了“新建”：模板里的字段都出来，都能填。必填的只有标题，所以保存能点了
  await createRow(page, bare).click();
  await expect(save(page)).toBeEnabled();
  await openDetails(page);
  await page.getByLabel("开发商", { exact: true }).fill("某个小作坊");
  await page.getByLabel("发行商", { exact: true }).fill("某个发行商");
  await page.getByLabel("版本名", { exact: true }).fill("初版");
  await save(page).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: bare })).toBeVisible();
  await expect(fact(page, "某个小作坊")).toBeVisible();
  await expect(fact(page, "初版")).toBeVisible();
  await expect(fact(page, "某个发行商")).toBeVisible();
  // 自己填的只归这个空间，不进公共目录
  await expect(page.getByText("这样东西是你自己录的，不在目录里")).toBeVisible();
  // 下次在联想里找得到它
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(bare);
  await expect(list(page).getByRole("option", { name: new RegExp(`^${escapeRegExp(bare)}\\s`) })).toBeVisible();

  // 自由添加不受影响：起个名字就能存，名字空着存不了
  await openForm(page);
  await save(page).click();
  await expect(page).toHaveURL(/\/items\/new/);
  expect(
    await page
      .getByLabel("名称")
      .evaluate(
        (element) => (element as HTMLInputElement).validity.valueMissing,
      ),
  ).toBe(true);
});

test("目录里有的也能自己填：挑版本的地方有“没有我这一版，自己填”；也能绕开目录点“新建”另成一个自己录的，详情页上点了“并过去”才并", async ({
  page,
}) => {
  // 只有一个版本的目录游戏：选中它以后，那一行上的按钮就是“没有我这一版，自己填”
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(OTHER);
  await list(page).getByRole("option", { name: new RegExp(`^${escapeRegExp(OTHER)}\\s`) }).click();
  await expect(existingVersion(page)).toBeVisible();
  await page.getByRole("button", { name: "没有我这一版，自己填" }).click();
  await expect(page.getByText(`这是《${OTHER}》下的新版本，和它别的版本不必一样。`)).toBeVisible();

  // 能照着目录里的那一版填：资料先填进来，是带着值的输入框，改哪儿留哪儿
  await openDetails(page);
  const base = page.getByLabel("照着哪一个填");
  await expect(base).toBeVisible();
  await base.selectOption({ index: 1 });
  await expect(page.getByLabel("发行商", { exact: true })).toHaveValue("测试发行商");
  await page.getByLabel("版本名", { exact: true }).fill("自己填的版本");
  await save(page).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: OTHER })).toBeVisible();
  await expect(fact(page, "自己填的版本")).toBeVisible();
  // 东西是目录里的，版本是自己填的
  await expect(page.getByText("版本资料是你自己填的")).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的")).toHaveCount(0);

  // 绕开目录：联想里有它，不点它，点“不是它？新建”，自己填
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(OTHER);
  await expect(addVersionRow(page, OTHER)).toBeVisible();
  await expect(createRow(page, OTHER)).toBeVisible();
  await createRow(page, OTHER).click();
  await openDetails(page);
  await page.getByLabel("版本名", { exact: true }).fill("绕开目录填的版本");
  await save(page).click();

  // 保存时不并：名字和目录里的一样，照样另成了一个自己录的东西
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: OTHER })).toBeVisible();
  await expect(fact(page, "绕开目录填的版本")).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的")).toBeVisible();
  // 详情页上一直提示：可能是目录里的那一样
  const offer = page.locator('section[aria-label="可能是已经有的东西"]');
  await expect(offer).toContainText("目录里的");
  await expect(offer).toContainText(`《${OTHER}》`);

  // 点了“并过去”：并到目录里的那个作品下，资料跟着来。版本资料对不上目录里的哪一版，留着，只改挂过去
  await offer.getByRole("button", { name: "并过去" }).click();
  await expect(page.getByText("并过去了", { exact: false })).toBeVisible();
  await expect(fact(page, "绕开目录填的版本")).toBeVisible();
  await expect(fact(page, DEVELOPER)).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的")).toHaveCount(0);
  await expect(page.getByText("版本资料是你自己填的")).toBeVisible();
  await expect(offer).toHaveCount(0);

  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(OTHER);
  await expect(list(page).getByRole("option")).toHaveCount(2);
  await expect(list(page).getByText("3 个版本")).toBeVisible();
});

test("不是标品的东西自由添加：起个名字，随手写几句备注，打上标签", async ({ page }) => {
  const name = `木勺 ${run}`;
  await openForm(page);

  // 没有选类别，只要起个名字；明面上只有名称、照片和备注，入手日期收在“更多信息”里，不写也行。失去日期录入的时候不出
  await expect(page.getByLabel("名称")).toBeVisible();
  await expect(page.getByLabel("入手日期", { exact: true })).toBeHidden();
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
  await expect(details).toContainText("入手日期、盒子、标签");
  await expect(details).toContainText("选填");
  await openDetails(page);
  await expect(page.getByLabel("入手日期", { exact: true })).toBeVisible();
  await expect(page.getByLabel("失去日期", { exact: true })).toHaveCount(0);
  // 自由添加在藏品层没有自带的字段
  await expect(page.getByLabel("条码", { exact: true })).toHaveCount(0);

  // 标签回车分隔，输到一半就点走了也算一个
  const tags = page.getByRole("textbox", { name: "标签" });
  await tags.fill("手作");
  await tags.press("Enter");
  await tags.fill("最爱");
  await notes(page).click();
  await expect(tags).toHaveValue("");
  await expect(page.getByRole("button", { name: "移除标签 手作" })).toBeVisible();

  await save(page).click();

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
  // 目录里的平台是能筛的字段：电脑上的那一件
  await page.getByRole("combobox", { name: "平台" }).selectOption("pc");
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

  // 在筛选面板里换视图，条件要跟着走。地址是早就拼好的，不能再往上面套一层参数
  await open(page, "/?category=game");
  await openFilters(page);
  await page.getByRole("dialog", { name: "筛选" }).getByRole("link", { name: "陈列架" }).click();
  await expect(page).toHaveURL(
    (url) => url.pathname === "/shelf" && url.searchParams.get("category") === "game",
  );
  await expect(page.getByRole("heading", { level: 1, name: "陈列架" })).toBeVisible();
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(3);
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

test("编辑藏品：引用了目录里的版本，那些资料只能看，自己记的照常能改", async ({ page }) => {
  await open(page, physicalUrl);
  await page.getByRole("link", { name: "编辑" }).click();

  // 标题、基本信息、版本都来自目录，这里只能看：标题就是作品卡上的一行字，不是输入框
  await expect(page.locator("form").filter({ visible: true }).getByLabel("标题")).toHaveCount(0);
  await expect(workCard(page).getByText(GAME, { exact: true })).toBeVisible();
  await expect(workCard(page).getByText("来自公共目录", { exact: false })).toBeVisible();
  await expect(editingVersion(page)).toContainText("Switch");
  await openDetails(page);
  await expect(brought(page, "developer")).toContainText(DEVELOPER);
  await expect(brought(page, "platform")).toContainText("Switch");
  await expect(page.getByLabel("开发商")).toHaveCount(0);
  await expect(page.getByLabel("平台")).toHaveCount(0);
  await expect(notes(page)).toHaveValue(
    "标准版，港中版\n2023 年首发\n全新未拆，429 元\n书房 A 架",
  );
  await notes(page).fill(
    "标准版，港中版\n2023 年首发\n近全新，500 元出给了朋友\n书房 A 架",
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

test("超大上传返回 413，非法 UUID 地址返回 404 而非服务器报错", async ({ page }) => {
  const oversize = await page.request.post("/api/upload", {
    multipart: {
      file: {
        name: "huge.jpg",
        mimeType: "image/jpeg",
        buffer: Buffer.alloc(26 * 1024 * 1024),
      },
    },
  });
  expect(oversize.status()).toBe(413);

  expect((await page.request.get("/media/not-a-uuid?size=thumb")).status()).toBe(404);
  const lookup = await page.request.get("/api/lookup?kind=editions&work=not-a-uuid");
  expect(lookup.status()).toBe(200);
  expect(await lookup.json()).toEqual({ editions: [] });

  await page.goto("/items/not-a-uuid");
  await expect(page.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
});

test("编辑时能换成别的版本：藏品改挂在它下面，换走的自己填的版本没人用了就删掉", async ({ page }) => {
  // 放在最后：换走以后数字版就没了，前面的“搜索和筛选”“删除藏品”还要用它。
  // 数字版那一件删掉的时候，它空出来的版本跟着删了：这个东西现在只有目录里的两个版本、两件藏品。
  // 再照着电脑上的版本填一个数字版（PC），录一件挂在它下面
  await saveDigitalCopy(page);
  const itemUrl = page.url();

  // 这一件挂在数字版上（PC）。挑版本时目录里的在前，自己填的在后
  await open(page, `${new URL(itemUrl).pathname}/edit`);
  const row = () => editingVersion(page);
  await expect(row()).toContainText("PC");

  // 换到同一样东西下的别的版本：这里只列现成的，不出“自己填”；挑好之前不能保存
  await page.getByRole("button", { name: "换成别的版本" }).click();
  await expect(chooser(page).getByText("目录里的版本")).toBeVisible();
  await expect(chooser(page).getByText("你填的版本")).toBeVisible();
  await expect(version(page, "Switch")).toBeVisible();
  await expect(chooser(page).getByRole("button", { name: "没有我这一版，自己填" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "保存修改" })).toBeDisabled();

  // 不换了就原样回去
  await page.getByRole("button", { name: "不换了" }).click();
  await expect(row()).toContainText("PC");

  // 真的换：挂到 Switch 那个版本上
  await page.getByRole("button", { name: "换成别的版本" }).click();
  await version(page, "Switch").click();
  await expect(row()).toContainText("Switch");
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(itemUrl);
  await expect(badge(page, "Switch")).toBeVisible();
  await expect(badge(page, "数字")).toHaveCount(0);
  // Switch 那个版本上原来有两件，现在三件
  await expect(page.getByText("还有 2 个藏品用的是同一个版本", { exact: false })).toBeVisible();

  // 数字版换走了，没有藏品在用，跟着删了：这样东西名下只剩目录里的两个版本（联想里是它那一行和最底下的“新建”）
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(GAME);
  await expect(gameRow(page)).toContainText("2 个版本");
  await expect(list(page).getByRole("option")).toHaveCount(2);
  await expect(createRow(page, GAME)).toBeVisible();
});
