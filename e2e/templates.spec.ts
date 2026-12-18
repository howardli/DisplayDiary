import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "./test";
import {
  closeFilters,
  createBox,
  existingVersion,
  fact,
  open,
  openDetails,
  openFilters,
  openForm,
  openSharedBox,
  pickDate,
  runTag,
  startHandFilling,
} from "./helpers";

// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const run = runTag();
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

// 表单里“更多信息”那个折叠框，收着的时候里面的也能找
const detailsBox = (page: Page) =>
  page.getByText("更多信息", { exact: true }).locator("xpath=ancestor::details[1]");

/** 打开“管理类别”：一个类别一行。 */
async function openManage(page: Page) {
  await openForm(page);
  await page.getByRole("button", { name: "管理类别" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "管理类别" })).toBeVisible();
  return dialog;
}

/** 管理里某个类别的那一行，按名字开头找。 */
const categoryRow = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("listitem").filter({ hasText: new RegExp(`^${name}`) });

/** 打开某个类别的字段：从管理里点它那一行的“字段”。 */
async function openFields(page: Page, name: string) {
  await openManage(page);
  await categoryRow(page, name).getByRole("button", { name: "字段" }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: `${name}的字段` })).toBeVisible();
  return editor;
}

/** 字段表单里的第几组：自己建的类别是 0 基本信息、1 版本、2 藏品；内置的只有藏品一组。 */
const layerOf = (editor: Locator, index: number) => editor.locator("form section").nth(index);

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

/** 保存类别的字段，等到这个弹窗关掉。存好之后回到管理，所以看的是“保存”这个按钮没了。 */
async function saveFields(editor: Locator) {
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    editor.page().getByRole("dialog").getByRole("button", { name: "保存", exact: true }),
  ).toHaveCount(0);
}

/** 打开“新建类别”的表单，名字先填上，字段还没加。 */
async function startCategory(page: Page, name: string) {
  await openForm(page);
  await page.getByRole("button", { name: "新建类别" }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByRole("heading", { name: "新建类别" })).toBeVisible();
  // 没有名字时建不了。名称、入手日期、失去日期、备注每个类别都有，新建的也有
  await expect(editor.getByRole("button", { name: "新建", exact: true })).toBeDisabled();
  await editor.getByLabel("名字").fill(name);
  await expect(editor.getByText("名称、入手日期、失去日期、备注", { exact: true })).toBeVisible();
  return editor;
}

/** 点“新建”，等到表单关掉，新建的类别选上了。 */
async function finishCategory(page: Page, editor: Locator, name: string) {
  await editor.getByRole("button", { name: "新建", exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
}

test("自己建的类别三层都能加字段；版本层空着时录入不出“版本”这一步", async ({ page }) => {
  const name = `手办 ${run}`;
  const work = `雷姆 ${run}`;

  const editor = await startCategory(page, name);
  await addField(editor, 0, "角色", "文本", { required: true });
  await addField(editor, 0, "厂商", "单选", { choices: ["Good Smile", "ALTER"] });
  // 提示是录的时候淡淡地写在框里的一句。文本、数字、多选有地方显示，所以只有这几种字段能写：
  // 角色是文本，有；厂商是单选，没有。换成多选就有了，写一句再换回单选就不带了，再换成多选也不会冒出来
  const basic = layerOf(editor, 0);
  await basic.getByLabel("提示").fill("比如 雷姆");
  await basic.getByLabel("字段的类型").nth(1).selectOption("多选");
  await basic.getByLabel("提示").nth(1).fill("可以选多个");
  await basic.getByLabel("字段的类型").nth(1).selectOption("单选");
  await expect(basic.getByLabel("提示")).toHaveCount(1);
  await basic.getByLabel("字段的类型").nth(1).selectOption("多选");
  await expect(basic.getByLabel("提示").nth(1)).toHaveValue("");
  // 单选、多选之间换，候选项还在（每一项后面有它自己的“去掉”）
  await basic.getByLabel("字段的类型").nth(1).selectOption("单选");
  await expect(basic.getByRole("button", { name: "去掉“Good Smile”" })).toBeVisible();
  await expect(basic.getByRole("button", { name: "去掉“ALTER”" })).toBeVisible();
  // 版本层不加字段。“是否”没有写提示的地方
  await addField(editor, 2, "开盒了吗", "是否");
  await expect(layerOf(editor, 2).getByLabel("提示")).toHaveCount(0);
  await finishCategory(page, editor, name);

  // 作品和藏品都有自己加的字段。必填的（角色）在明面上，选填的收在“更多信息”里；
  // 版本层是空的，所以“更多信息”里没有“版本”这一组（顶上那一组叫“版本”，只是用它认出录的是哪一个）
  // 基本信息上有字段：和书籍、唱片、游戏一个走法，一开头只出标题，一句话交代两条路。
  // 没点“新建”之前字段不出，也还不能保存（预制的和自己建的只差能不能贴豆瓣链接，这句话里没有那半句）
  await expect(page.getByText("搜到就点一下，资料跟着带出来；搜不到的点“新建”自己填。")).toBeVisible();
  await expect(page.getByLabel("角色")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeDisabled();
  await expect(page.getByText("先选一个，或者点“新建”自己填")).toBeVisible();

  // 还没有录过这个名字的：查完了，联想底下是“新建《名字》”；点了它，列表收起，字段才出来
  const looked = page.waitForResponse((response) => response.url().includes("/api/lookup"));
  await page.getByLabel("标题").fill(work);
  await looked;
  const create = page
    .getByRole("listbox", { name: "已经录过的" })
    .getByRole("option", { name: `新建《${work}》` });
  await expect(create).toContainText("还没有录过");
  await create.click();
  await expect(page.getByRole("listbox", { name: "已经录过的" })).toHaveCount(0);
  await expect(page.getByLabel("角色")).toBeVisible();
  // 写的提示淡淡地写在框里
  await expect(page.getByLabel("角色")).toHaveAttribute("placeholder", "比如 雷姆");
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
  await expect(existingVersion(page)).toHaveCount(0);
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

test("新建类别时开了“区分实体和数字”：建好以后录的东西默认是实体，藏品层的字段能只给一种形态用", async ({
  page,
}) => {
  const name = `游戏机 ${run}`;
  const editor = await startCategory(page, name);
  await editor.getByRole("switch").click();
  await addField(editor, 2, "激活码", "文本");
  await layerOf(editor, 2).getByLabel("用于哪种形态").selectOption("digital");
  await finishCategory(page, editor, name);

  // 形态记在藏品层，默认是实体（类别是刚建的，它的模板还没进表单手里的清单，也要认得出它区分形态）；
  // 只有数字才填的“激活码”在实体下不出
  await page.getByLabel("标题").fill(`某台游戏机 ${run}`);
  await openDetails(page);
  const shape = page.getByRole("radiogroup", { name: "形态" });
  await expect(shape.getByRole("radio", { name: "实体" })).toBeChecked();
  await expect(page.getByLabel("激活码")).toHaveCount(0);
  await shape.getByRole("radio", { name: "数字" }).click();
  await page.getByLabel("激活码").fill("XXXX-9999");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, "数字")).toBeVisible();
  await expect(fact(page, "XXXX-9999")).toBeVisible();
});

test("版本层空着的类别后来加了字段，就能在同一个作品下分版本", async ({ page }) => {
  const name = `球鞋 ${run}`;
  const work = `Air Force 1 ${run}`;

  const creating = await startCategory(page, name);
  await addField(creating, 0, "品牌", "文本");
  await finishCategory(page, creating, name);

  await startHandFilling(page, work);
  await openDetails(page);
  await page.getByLabel("品牌").fill("Nike");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const first = new URL(page.url()).pathname;

  // 给版本层加一个“配色”
  const editor = await openFields(page, name);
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

test("自己建的类别里的日期字段也从面板上选：可以只选到年或者年月，回头换年份留得住的留着", async ({
  page,
}) => {
  const name = `影碟 ${run}`;
  const creating = await startCategory(page, name);
  await addField(creating, 1, "发行日期", "日期");
  await finishCategory(page, creating, name);

  await startHandFilling(page, `某部电影 ${run}`);
  // 类别里的日期字段收在“更多信息”里，一样从面板上选。只选到年月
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
  const creating = await startCategory(page, name);
  await addField(creating, 1, "发行年份", "数字");
  await finishCategory(page, creating, name);

  await startHandFilling(page, `某套模型 ${run}`);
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

test("自己建的类别能挑封面的形状、勾署名、给字段写提示和单位：卡片按挑的形状排、标题下先写署名；名字和署名都对上才算同一样东西", async ({
  page,
}) => {
  const name = `画册 ${run}`;
  const title = `某本画册 ${run}`;
  // 单独用一个盒子：里面只有这个类别的东西，那一行卡片的形状就是它挑的那个
  const box = await createBox(page, `画册架 ${run}`);
  const boxId = box.split("/").pop()!;

  const editor = await startCategory(page, name);
  const shape = editor.getByLabel("封面的形状");
  await expect(shape.locator("option")).toHaveText(["竖的（3:4）", "书（7:10）", "方（1:1）"]);
  await shape.selectOption({ label: "书（7:10）" });
  await addField(editor, 0, "导演", "文本");
  await addField(editor, 0, "年份", "数字");
  // 署名的勾选框只出在基本信息的文本字段上：导演有，年份（数字）没有
  const byline = layerOf(editor, 0).getByRole("checkbox", { name: "署名" });
  await expect(byline).toHaveCount(1);
  await byline.check();
  // 文本和数字的字段各能写一句提示，数字的还能写单位
  const basic = layerOf(editor, 0);
  const hints = basic.getByLabel("提示");
  await expect(hints).toHaveCount(2);
  await hints.nth(0).fill("比如 宫崎骏");
  await hints.nth(1).fill("出品的那一年");
  await basic.getByLabel("单位").fill("年");
  await finishCategory(page, editor, name);

  await openForm(page, "", boxId);
  await page.getByRole("radio", { name }).click();
  await startHandFilling(page, title);
  await openDetails(page);
  await expect(page.getByLabel("导演")).toHaveAttribute("placeholder", "比如 宫崎骏");
  await expect(page.getByLabel("年份")).toHaveAttribute("placeholder", "出品的那一年");
  // 单位写在数字框的右边
  await expect(page.getByLabel("年份").locator("..")).toHaveText("年");
  await page.getByLabel("导演").fill("某人");
  await page.getByLabel("年份").fill("2010");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 详情页上数字后面跟着单位
  await expect(fact(page, "2010 年")).toBeVisible();

  // 盒子里：卡片按书排（宽高比 0.7），标题下先写导演，再是带单位的年份
  await open(page, box);
  await expect(page.getByRole("link", { name: title })).toContainText("某人");
  await expect(page.getByRole("link", { name: title })).toContainText("2010 年");
  await expect(page.locator("main ul.cover-row").first()).toHaveCSS("--ratio", "0.7");

  // 再录一件：名字和导演一样，年份没填。名字和署名都对上就是同一样东西，详情页上提示可能就是已经有的那一样
  await openForm(page, "", boxId);
  await page.getByRole("radio", { name }).click();
  await page.getByLabel("标题").fill(title);
  await page
    .getByRole("listbox", { name: "已经录过的" })
    .getByRole("button", { name: new RegExp(`^(不是它？)?新建《${title}》`) })
    .click();
  await openDetails(page);
  await page.getByLabel("导演").fill("某人");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const offer = page.locator('section[aria-label="可能是已经有的东西"]');
  await expect(offer).toContainText(`你录的《${title}》，可能就是已经有的这样东西`);

  // 回头改字段：挑的形状、勾的署名、写的提示和单位都还在
  const again = await openFields(page, name);
  await expect(again.getByLabel("封面的形状")).toHaveValue("0.7");
  await expect(layerOf(again, 0).getByRole("checkbox", { name: "署名" })).toBeChecked();
  const kept = layerOf(again, 0).getByLabel("提示");
  await expect(kept.nth(0)).toHaveValue("比如 宫崎骏");
  await expect(kept.nth(1)).toHaveValue("出品的那一年");
  await expect(layerOf(again, 0).getByLabel("单位")).toHaveValue("年");
});

test("内置的类别只能往藏品上加字段，自带的字段不能动", async ({ page }) => {
  const editor = await openFields(page, "书籍");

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
  // 自己建的类别能挑的封面形状、能勾的署名，预制的写在自己的定义里：这儿只说一声是怎么定的
  await expect(editor.getByText("封面的形状是 7:10，卡片上标题下先写“作者”，也是定死的。")).toBeVisible();
  // 预制的类别不出挑形状的地方
  await expect(editor.getByLabel("封面的形状")).toHaveCount(0);

  // 这四个是默认字段，自己再加一个同名的会被拦下
  await addField(editor, 0, "入手日期", "文本");
  await addField(editor, 0, "备注", "文本");
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(editor.getByText("“入手日期”是每个类别都有的，不用再加")).toBeVisible();
  await expect(editor.getByText("“备注”是每个类别都有的，不用再加")).toBeVisible();
  const remove = layerOf(editor, 0).getByRole("button", { name: "删掉这个字段" });
  await remove.first().click();
  await remove.first().click();

  await addField(editor, 0, "书衣状态", "单选", { choices: ["完好", "磨损"] });
  // 内置的类别在藏品层已经没有字段了：想要一个能筛的“成色”，自己加一个就是
  await addField(editor, 0, "成色", "文本");
  await saveFields(editor);

  // “书籍”里有这两个字段。它们是选填的，收在“更多信息”里
  await openForm(page, "category=book");
  await expect(page.getByLabel("书衣状态")).toBeHidden();
  await openDetails(page);
  await expect(page.getByLabel("书衣状态")).toBeVisible();
  await expect(page.getByLabel("成色", { exact: true })).toBeVisible();

  // 存过的字段类型不能改
  const again = await openFields(page, "书籍");
  await expect(layerOf(again, 0).getByLabel("字段的类型").last()).toBeDisabled();
});

test("类别的名字就是它字段的名字：改名跟着改；类别删掉以后字段跟着没了，同一个名字还能再建", async ({
  page,
}) => {
  const name = `电影 ${run}`;
  const renamed = `动画片 ${run}`;
  const editor = await startCategory(page, name);
  await addField(editor, 0, "导演", "文本");
  await finishCategory(page, editor, name);

  // 管理里改了类别的名字：它的字段弹窗跟着换了名字，加过的字段还在
  const manage = await openManage(page);
  await manage.getByRole("button", { name: `给“${name}”改名` }).click();
  await manage.getByLabel("新的名字").fill(renamed);
  await manage.getByRole("button", { name: "保存", exact: true }).click();
  await expect(manage.getByText(renamed, { exact: true })).toBeVisible();
  await manage.getByRole("button", { name: "完成" }).click();
  const fields = await openFields(page, renamed);
  await expect(layerOf(fields, 0).getByLabel("字段的名称")).toHaveValue("导演");
  await fields.getByRole("button", { name: "取消" }).click();

  // 删掉这个类别（里面还没有藏品），清单里就没有它了
  const again = await openManage(page);
  await again.getByRole("button", { name: `删除“${renamed}”` }).click();
  await again.getByRole("button", { name: "确认删除" }).click();
  await expect(again.getByText(renamed, { exact: true })).toHaveCount(0);
  await again.getByRole("button", { name: "完成" }).click();
  await expect(page.getByRole("radio", { name: renamed })).toHaveCount(0);

  // 同一个名字还能再建：新的是一张白纸，没有上一次加的字段
  const fresh = await startCategory(page, name);
  await expect(fresh.getByLabel("字段的名称")).toHaveCount(0);
  await finishCategory(page, fresh, name);
});
