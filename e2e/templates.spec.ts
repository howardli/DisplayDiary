import { expect, test, type Locator, type Page } from "@playwright/test";
import { closeFilters, login, logout, open, openDetails, openFilters, openForm, openSharedBox, pickDate } from "./helpers";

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

// 表单里“更多信息”那个折叠框，收着的时候里面的也能找
const detailsBox = (page: Page) =>
  page.getByText("更多信息", { exact: true }).locator("xpath=ancestor::details[1]");

/** 打开“管理类别和模板”，里面分两段：类别和模板。 */
async function openManage(page: Page) {
  await openForm(page);
  await page.getByRole("button", { name: "管理类别和模板" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "管理类别和模板" })).toBeVisible();
  return dialog;
}

/** 管理里模板的那一行。自带的和自建的都在，按名字开头找。 */
const templateRow = (page: Page, name: string) =>
  page
    .getByRole("dialog")
    .getByRole("listitem")
    // 有“字段”按钮的是模板的行，类别的那一段没有
    .filter({ has: page.getByRole("button", { name: "字段" }) })
    .filter({ hasText: new RegExp(`^${name}`) });

/** 打开某个模板的字段弹窗：从管理里点它那一行的“字段”。 */
async function openTemplateFields(page: Page, name: string) {
  await openManage(page);
  await templateRow(page, name).getByRole("button", { name: "字段" }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: `${name}的字段` })).toBeVisible();
  return editor;
}

/** 模板弹窗里的第几组：自建的模板是 0 基本信息、1 版本、2 藏品；自带的只有藏品一组。 */
const layerOf = (editor: Locator, index: number) => editor.locator("form > section").nth(index);

/**
 * 在某一组里加一个字段。choices 是单选、多选的候选项。
 * 加完之后它排在那一组的最后，所以都取最后一个。
 */
async function addField(
  editor: Locator,
  layer: number,
  label: string,
  kind: "文本" | "数字" | "日期" | "单选" | "多选" | "是否",
  { required = false, choices = [] }: { required?: boolean; choices?: string[] } = {},
) {
  const group = layerOf(editor, layer);
  await group.getByRole("button", { name: "加一个字段" }).click();
  await group.getByLabel("字段的名称").last().fill(label);
  await group.getByLabel("字段的类型").last().selectOption(kind);
  if (required) await group.getByRole("checkbox", { name: "必填" }).last().click();
  for (const choice of choices) {
    const input = group.getByLabel("候选项").last();
    await input.fill(choice);
    await input.press("Enter");
  }
}

/**
 * 保存模板的字段，等到这个弹窗关掉。
 * 存好之后会回到原来打开它的那个弹窗（新建类别，或者管理），所以看的是“保存”这个按钮没了。
 */
async function saveFields(editor: Locator) {
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    editor.page().getByRole("dialog").getByRole("button", { name: "保存", exact: true }),
  ).toHaveCount(0);
}

/** 新建一个自建的模板，再建一个用它的类别，建好之后类别就选上了。 */
async function createOwnTemplate(page: Page, name: string) {
  await openForm(page);
  await page.getByRole("button", { name: "新建类别" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "新建一个模板" }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: "新建模板" })).toBeVisible();
  await editor.getByLabel("名字").fill(name);
  // 名称、入手日期、失去日期、备注每个模板都有，刚建的也有
  await expect(editor.getByText("名称、入手日期、失去日期、备注", { exact: true })).toBeVisible();
  return editor;
}

test("自建的模板三层都能加字段；版本层空着时录入不出“版本”这一步", async ({ page }) => {
  const name = `手办 ${run}`;
  const work = `雷姆 ${run}`;

  const editor = await createOwnTemplate(page, name);
  await addField(editor, 0, "角色", "文本", { required: true });
  await addField(editor, 0, "厂商", "单选", { choices: ["Good Smile", "ALTER"] });
  // 版本层不加字段
  await addField(editor, 2, "开盒了吗", "是否");
  await saveFields(editor);

  // 存好之后回到新建类别，刚建的模板已经替人选上了
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("模板").locator("option:checked")).toHaveText(`${name}（自建）`);
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");

  // 作品和藏品都有自己加的字段。必填的（角色）在明面上，选填的收在“更多信息”里；
  // 版本层是空的，所以“更多信息”里没有“版本”这一组（顶上那一组叫“版本”，只是用它认出录的是哪一个）
  await page.getByLabel("标题").fill(work);
  await expect(page.getByLabel("角色")).toBeVisible();
  await expect(page.getByLabel("厂商")).toBeHidden();
  await openDetails(page);
  await expect(page.getByLabel("厂商")).toBeVisible();
  await expect(page.getByLabel("开盒了吗")).toBeVisible();
  await expect(detailsBox(page).getByRole("heading", { name: "版本", exact: true })).toHaveCount(0);

  // 必填的字段没填存不了
  await page.getByLabel("厂商").selectOption("Good Smile");
  await page.getByLabel("开盒了吗").selectOption("false");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("角色是必填的")).toBeVisible();
  await expect(page).not.toHaveURL(ITEM_URL);

  await page.getByLabel("角色").fill("雷姆");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const first = new URL(page.url()).pathname;

  // 详情页：类别名在标题上面；作品层和藏品层有自己加的字段，没有版本那一栏
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  await expect(fact(page, "雷姆")).toBeVisible();
  await expect(fact(page, "Good Smile")).toBeVisible();
  await expect(fact(page, "否")).toBeVisible();
  await expect(page.getByRole("heading", { name: "版本", exact: true })).toHaveCount(0);

  // 共用的测试盒子里的卡片：标题下面那一行是作品层的字段
  await openSharedBox(page);
  await expect(page.getByRole("link", { name: work })).toContainText("雷姆 · Good Smile");

  // 再录一件同款：这个作品只有一个（默认）版本，联想里点一下就选中它，直接填藏品
  await openForm(page);
  await page.getByRole("radio", { name }).click();
  await page.getByLabel("标题").fill(work);
  await page.getByRole("option").filter({ hasText: "个藏品" }).first().click();
  await expect(page.getByText("用的是已经录过的版本")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "没有我这一版，自己填" })).toHaveCount(0);
  await openDetails(page);
  await expect(detailsBox(page).getByRole("heading", { name: "版本", exact: true })).toHaveCount(0);
  await page.getByLabel("开盒了吗").selectOption("true");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  expect(new URL(page.url()).pathname).not.toBe(first);

  // 自己加的单选字段能筛选。筛选面板开着的时候改条件，列表在后面刷新，所以每改一次都收起来看一眼
  await open(page, "/");
  await openFilters(page);
  await page.getByRole("combobox", { name: "类别" }).selectOption({ label: name });
  await closeFilters(page);
  await expect(page.getByRole("link", { name: work })).toHaveCount(2);
  await openFilters(page);
  await page.getByRole("combobox", { name: "厂商" }).selectOption({ label: "Good Smile" });
  await closeFilters(page);
  await expect(page.getByRole("link", { name: work })).toHaveCount(2);
  await openFilters(page);
  await page.getByRole("combobox", { name: "厂商" }).selectOption({ label: "ALTER" });
  await closeFilters(page);
  await expect(page.getByRole("link", { name: work })).toHaveCount(0);
});

test("版本层空着的模板后来加了字段，就能在同一个作品下分版本", async ({ page }) => {
  const name = `球鞋 ${run}`;
  const work = `Air Force 1 ${run}`;

  const creating = await createOwnTemplate(page, name);
  await addField(creating, 0, "品牌", "文本");
  await saveFields(creating);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.getByLabel("标题").fill(work);
  await openDetails(page);
  await page.getByLabel("品牌").fill("Nike");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const first = new URL(page.url()).pathname;

  // 给版本层加一个“配色”
  const editor = await openTemplateFields(page, name);
  await addField(editor, 1, "配色", "单选", { choices: ["黑白", "纯白"] });
  await saveFields(editor);

  // 已经录的那件还挂在默认版本上，编辑页上多出了版本这一组。
  // 选填的品牌填过了，所以“更多信息”是摊开的
  await open(page, `${first}/edit`);
  await expect(page.getByLabel("配色")).toBeVisible();
  await expect(detailsBox(page).getByRole("heading", { name: "版本", exact: true })).toBeVisible();

  // 再录一件：同一个作品，这时可以自己填一个新版本了
  await openForm(page);
  await page.getByRole("radio", { name }).click();
  await page.getByLabel("标题").fill(work);
  await page.getByRole("option").filter({ hasText: "个藏品" }).first().click();
  await page.getByRole("button", { name: "没有我这一版，自己填" }).click();
  await openDetails(page);
  await page.getByLabel("配色").selectOption("纯白");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  expect(new URL(page.url()).pathname).not.toBe(first);
  await expect(fact(page, "纯白")).toBeVisible();

  // 卡片角标是版本层第一个单选字段
  await openSharedBox(page);
  const cards = page.getByRole("link", { name: work });
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "纯白" })).toHaveCount(1);
});

test("自建模板里的日期字段也从面板上选：可以只选到年或者年月，回头换年份留得住的留着", async ({ page }) => {
  const name = `影碟 ${run}`;
  const creating = await createOwnTemplate(page, name);
  await addField(creating, 1, "发行日期", "日期");
  await saveFields(creating);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.getByLabel("标题").fill(`某部电影 ${run}`);
  // 模板里的日期字段收在“更多信息”里，一样从面板上选。只选到年月
  await openDetails(page);
  const released = page.getByLabel("发行日期", { exact: true });
  await expect(released).toHaveText("选择日期");
  await pickDate(page, "发行日期", "2008-10");
  await expect(released).toHaveText("2008-10");

  // 再点开，接着往下选日子；选完面板自己收起
  await released.click();
  const picker = page.getByRole("dialog", { name: "选择日期" }).filter({ visible: true });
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

  await pickDate(page, "发行日期", "2024");

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 详情页上照选的显示：发行日期只有年
  await expect(fact(page, "2024")).toBeVisible();
});

test("“更多信息”里写得不对时它自己摊开；收起来之后，入口上写着", async ({ page }) => {
  const name = `模型 ${run}`;
  const creating = await createOwnTemplate(page, name);
  await addField(creating, 1, "发行年份", "数字");
  await saveFields(creating);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.getByLabel("标题").fill(`某套模型 ${run}`);
  await openDetails(page);
  await page.getByLabel("发行年份").fill("很久以前");
  // 收起来再保存
  const entry = page.getByText("更多信息", { exact: true });
  await entry.click();

  await page.getByRole("button", { name: "保存", exact: true }).click();
  // 错在“更多信息”里面，所以它自己摊开，错误写在那一项下面
  await expect(page.getByText("发行年份要是数字")).toBeVisible();
  await expect(page.getByLabel("发行年份")).toBeVisible();
  await expect(page).not.toHaveURL(ITEM_URL);

  // 再收起来：入口上写着有写得不对的地方
  await entry.click();
  await expect(entry.locator("..")).toContainText("有写得不对的地方");
  await expect(page.getByLabel("发行年份")).toBeHidden();

  // 改对了就能存
  await entry.click();
  await page.getByLabel("发行年份").fill("2023");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, "2023")).toBeVisible();
});

test("自带的模板只能往藏品上加字段，加了之后用它的类别都能填", async ({ page }) => {
  const editor = await openTemplateFields(page, "书籍");

  // 自带的字段折在一起只给人看，能加字段的只有藏品一组
  await expect(editor.getByRole("button", { name: "加一个字段" })).toHaveCount(1);
  // 基本信息两项、版本连形态八项。藏品层自带的已经没有字段，所以不列
  await expect(editor.getByText("自带的 10 个字段，不能改")).toBeVisible();
  await expect(editor.getByText("名称、入手日期、失去日期、备注", { exact: true })).toBeVisible();
  await editor.getByText("自带的 10 个字段，不能改").click();
  await expect(editor.getByText("藏品 · 实体")).toHaveCount(0);
  await expect(editor.getByText("藏品 · 数字")).toHaveCount(0);
  // 说明这些字段自己录的时候都是选填的，从目录里选中时带出来、只能看
  await expect(editor.getByText("自己录的时候这些都是选填的", { exact: false })).toBeVisible();
  await expect(editor.getByText("它们带着值出现，只能看，不能改", { exact: false })).toBeVisible();

  // 这四个是默认字段，自己再加一个同名的会被拦下
  await addField(editor, 0, "入手日期", "文本");
  await addField(editor, 0, "备注", "文本");
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(editor.getByText("“入手日期”是每个模板都有的，不用再加")).toBeVisible();
  await expect(editor.getByText("“备注”是每个模板都有的，不用再加")).toBeVisible();
  const remove = layerOf(editor, 0).getByRole("button", { name: "删掉这个字段" });
  await remove.first().click();
  await remove.first().click();

  await addField(editor, 0, "书衣状态", "单选", { choices: ["完好", "磨损"] });
  // 自带的模板在藏品层已经没有字段了：想要一个能筛的“成色”，自己加一个就是
  await addField(editor, 0, "成色", "文本");
  await saveFields(editor);

  // 内置的“书籍”类别里有这两个字段。它们是选填的，收在“更多信息”里
  await openForm(page, "category=book");
  await expect(page.getByLabel("书衣状态")).toBeHidden();
  await openDetails(page);
  await expect(page.getByLabel("书衣状态")).toBeVisible();
  await expect(page.getByLabel("成色", { exact: true })).toBeVisible();

  // 自己新建的、也用书籍模板的类别里也有
  await openForm(page);
  await page.getByRole("button", { name: "新建类别" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(`画册 ${run}`);
  await dialog.getByLabel("模板").selectOption({ label: "书籍" });
  await expect(dialog.getByText("作者、出版社、出版年、ISBN。能搜到目录里的书，也能扫 ISBN")).toBeVisible();
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();
  await openDetails(page);
  await expect(page.getByLabel("书衣状态")).toBeVisible();

  // 存过的字段类型不能改
  const again = await openTemplateFields(page, "书籍");
  await expect(layerOf(again, 0).getByLabel("字段的类型").last()).toBeDisabled();
});

test("模板的名字不能重复；自带的不能删，自建的还有类别在用时不能删", async ({ page }) => {
  const name = `电影 ${run}`;
  const dialog = await openManage(page);

  // 自带的三个排在前面，标着“自带”，没有删除
  await expect(templateRow(page, "书籍")).toContainText("自带");
  await expect(dialog.getByRole("button", { name: "删除模板“书籍”" })).toHaveCount(0);

  await dialog.getByRole("button", { name: "新建模板" }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("名字").fill("书籍");
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(editor.getByText("已经有一个叫这个名字的模板了")).toBeVisible();
  await editor.getByLabel("名字").fill(name);
  await saveFields(editor);

  // 存好之后回到管理，新建的排在自带的后面
  await expect(templateRow(page, name)).toContainText("自建");

  // 建一个用它的类别
  await page.getByRole("dialog").getByRole("button", { name: "完成" }).click();
  await page.getByRole("button", { name: "新建类别" }).click();
  const creating = page.getByRole("dialog");
  await creating.getByLabel("名字").fill(`蓝光 ${run}`);
  await creating.getByLabel("模板").selectOption({ label: `${name}（自建）` });
  // 还没有字段的模板会提醒一句
  await expect(
    creating.getByText("这个模板还没有字段，录的时候只有名字、两个日期和照片。"),
  ).toBeVisible();
  await creating.getByRole("button", { name: "新建", exact: true }).click();
  await expect(creating).toBeHidden();

  // 有类别在用的模板删不掉
  const manage = await openManage(page);
  await manage.getByRole("button", { name: `删除模板“${name}”` }).click();
  await manage.getByRole("button", { name: "确认删除" }).click();
  await expect(manage.getByText(`还有类别在用“${name}”这个模板，先把那些类别删掉`)).toBeVisible();

  // 类别删掉之后就能删了
  await manage.getByRole("button", { name: `删除“蓝光 ${run}”` }).click();
  await manage.getByRole("button", { name: "确认删除" }).click();
  await expect(manage.getByText(`蓝光 ${run}`, { exact: true })).toHaveCount(0);
  await manage.getByRole("button", { name: `删除模板“${name}”` }).click();
  await manage.getByRole("button", { name: "确认删除" }).click();
  await expect(manage.getByText(name, { exact: true })).toHaveCount(0);
});
