import { expect, test, type Page } from "./test";
import { brought, fact, open, openDetails, openForm, workCard } from "./helpers";

// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const run = Date.now().toString(36);
const TITLE = `归类测试小说 ${run}`;
const AUTHOR = `归类测试作者 ${run}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

// 作品用户看不见，所以自己录的东西并不不由保存来认：名字和作者都一样，也照样另成一个自己录的。
// 挂着它的藏品的详情页上一直提示“可能就是已经有的这样东西”，点了“并过去”才并
// （见 src/lib/items/queries/merge.ts、src/lib/items/mutations.ts 的 mergeOwnThing）。这里用手填的书试：书是按名字和作者认的。

test.describe.configure({ mode: "serial" });

// 标题输入框下面联想出来的列表。
const list = (page: Page) => page.getByRole("listbox", { name: "已经录过的" });
const save = (page: Page) => page.getByRole("button", { name: "保存", exact: true });
// 联想底下的“新建《标题》”。已经有同名的了时它是上面那一行“不是它？新建《标题》”
const createRow = (page: Page, title: string) =>
  list(page).getByRole("button", { name: new RegExp(`^(不是它？)?新建《${title}》`) });
// 详情页上“可能就是已经有的东西”那一块提示，和里面的“并过去”
const offer = (page: Page) => page.locator('section[aria-label="可能是已经有的东西"]');
const merge = (page: Page) => offer(page).getByRole("button", { name: "并过去" });

/** 打开书籍的表单，填上名字，点联想底下的“新建”：书一开头只出标题，点了它字段才出来，不从里面选，自己往下填。 */
async function typeTitle(page: Page, title: string) {
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(title);
  await createRow(page, title).click();
}

test("名字和作者都一样的照样另成一个；详情页上一直提示，点了“并过去”才并，版本一样的直接用已有的那个", async ({
  page,
}) => {
  await typeTitle(page, TITLE);
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 还没有别的和它一样：不出提示
  await expect(offer(page)).toHaveCount(0);

  // 再录一本，名字和作者都一样。联想里已经有它了，底下贴着的那一行不是“新建”，是“加一个自己的版本”
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await expect(list(page).getByRole("option")).toHaveCount(2);
  await expect(
    list(page).getByRole("option", { name: `给《${TITLE}》加一个自己的版本` }),
  ).toBeVisible();
  // 不从联想里选，自己照样填一遍：点上面那一行“不是它？新建”
  await createRow(page, TITLE).click();
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await save(page).click();

  // 保存时并不并：还是另一样自己录的东西，各是各的版本
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByText("还有 1 个藏品用的是同一个版本", { exact: false })).toHaveCount(0);
  // 详情页上一直提示：可能就是已经有的那一样，带着作者，和已经有几件藏品在用它
  await expect(offer(page)).toBeVisible();
  await expect(offer(page)).toContainText(`你录的《${TITLE}》，可能就是已经有的这样东西`);
  await expect(offer(page)).toContainText("你以前录的");
  await expect(offer(page)).toContainText(AUTHOR);
  await expect(offer(page)).toContainText("已经有 1 件藏品");

  // 点了“并过去”才并：版本资料一模一样，两件藏品用的是同一个版本；说了一声，提示跟着没了
  await merge(page).click();
  await expect(page.getByText("并过去了", { exact: false })).toBeVisible();
  await expect(page.getByText("还有 1 个藏品用的是同一个版本", { exact: false })).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  // 重新打开一遍（等页面接管完，见 helpers 的 open：刷新后流式送来的那一份和画出来的那一份会短暂同时存在）也不会再提示
  await open(page, new URL(page.url()).pathname);
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await expect(page.getByText("还有 1 个藏品用的是同一个版本", { exact: false })).toBeVisible();

  // 联想里它还是一行，写着两件
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await expect(list(page).getByRole("option")).toHaveCount(2);
  await expect(list(page).getByRole("option", { name: /2 个藏品$/ })).toHaveCount(1);
});

test("作者一样、出版社不一样的也算同一样东西：并过去时对不上的版本留着，只改挂到那样东西下；作者不一样的不提示", async ({
  page,
}) => {
  await typeTitle(page, TITLE);
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await page.getByLabel("出版社").fill("乙出版社");
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 和上一步并好的那一样名字、作者都一样：一保存就提示。先不管它
  await expect(offer(page)).toBeVisible();
  const ownUrl = page.url();

  // 没有并：同一样东西在联想里占两行，各是各的
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(TITLE);
  await expect(list(page).getByRole("option", { name: /2 个藏品$/ })).toHaveCount(1);
  await expect(list(page).getByRole("option", { name: /1 个藏品$/ })).toHaveCount(1);

  // 名字一样、作者是另一个人：点“不是它？新建”，另一样东西。它和谁都不一样，不出提示
  await createRow(page, TITLE).click();
  await openDetails(page);
  await page.getByLabel("作者").fill(`别人 ${run}`);
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(offer(page)).toHaveCount(0);

  // 回到出版社不一样的那一件：提示里只有作者一样的那个，没有作者是别人的那一样
  await open(page, new URL(ownUrl).pathname);
  await expect(offer(page)).toBeVisible();
  await expect(offer(page).getByRole("listitem")).toHaveCount(1);
  await expect(offer(page)).not.toContainText("别人");
  await merge(page).click();
  await expect(page.getByText("并过去了", { exact: false })).toBeVisible();
  // 版本对不上已有的哪一个（出版社不一样）：留着，只改挂到那样东西下。资料还是自己录的、自己填的
  await expect(fact(page, "乙出版社")).toBeVisible();
  await expect(page.getByText("这样东西是你自己录的，不在目录里")).toBeVisible();
  await expect(page.getByText("版本资料是你自己填的")).toBeVisible();
  await expect(page.getByText("还有 1 个藏品用的是同一个版本", { exact: false })).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);

  // 联想里：名字和作者都一样的并成了一行，两个版本；作者是另一个人的自己一行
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

  // 再录一本，只把大小写换了：照样另成一个；详情页上按整个名字认出来，可能是同一样东西
  await typeTitle(page, short.toLowerCase());
  await openDetails(page);
  await page.getByLabel("作者").fill(AUTHOR);
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 保存时什么都没替人做，不说“之前就录过”
  await expect(page.getByText("这样东西之前就录过", { exact: false })).toHaveCount(0);
  await expect(offer(page)).toBeVisible();
  await merge(page).click();
  await expect(page.getByText("并过去了", { exact: false })).toBeVisible();
  await expect(page.getByText("还有 1 个藏品用的是同一个版本", { exact: false })).toBeVisible();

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
