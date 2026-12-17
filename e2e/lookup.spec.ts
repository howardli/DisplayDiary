import { expect, test, type Page } from "./test";
import { brought, openDetails, openForm, runScript, runTag, workCard } from "./helpers";
import { catalogAlbum, catalogBook, catalogGame, importCatalog } from "./fixtures";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// 录入时找已经有的东西（见 src/lib/items/queries/lookup.ts 的 lookupWorks）：名字以外，还能按基本信息里的文字找
// （书的作者、唱片的艺术家、游戏的开发商）；打的是一串 ISBN 时先精确找，对上的排在最前面。
// 目录里的东西先走真实的导入脚本进公共目录。每次运行用不一样的名字和编号：公共目录是留着不清的。

const stamp = Date.now();
const run = runTag();
const AUTHOR = `按作者找的作者 ${run}`;
const OTHER_AUTHOR = `按作者找的另一个作者 ${run}`;
const FIRST = `按作者找的书甲 ${run}`;
const SECOND = `按作者找的书乙 ${run}`;
// 13 位、978 开头，后面跟着这次运行的时间，不和上次的撞上
const ISBN = `978${String(stamp % 10_000_000_000).padStart(10, "0")}`;
const OWN_ISBN = `978${String((stamp + 7) % 10_000_000_000).padStart(10, "0")}`;
// 书名里带着另一本书的 ISBN：打那个 ISBN 时，它按名字也对得上。用来看谁排在前面
const NOTES = `读书笔记 ${ISBN}`;
const ARTIST = `按作者找的歌手 ${run}`;
const ALBUM = `按作者找的专辑 ${run}`;
const DEVELOPER = `按作者找的开发商 ${run}`;
const GAME = `按作者找的游戏 ${run}`;
const OWN_TITLE = `按作者找的自己录的书 ${run}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.beforeAll(async () => {
  await importCatalog("books", [
    catalogBook(`${stamp}1`, FIRST, AUTHOR, { isbn: ISBN }),
    catalogBook(`${stamp}2`, SECOND, AUTHOR),
    catalogBook(`${stamp}3`, NOTES, OTHER_AUTHOR),
  ]);
  await importCatalog("music", [catalogAlbum(`${stamp}4`, ALBUM, ARTIST)]);
  await importCatalog("games", [
    catalogGame(`${stamp}5`, GAME, "Nintendo Switch", { developer: DEVELOPER }),
  ]);
});

// 标题输入框下面联想出来的列表，和已经录过的东西的那些行。
// 贴在底下的“新建《关键词》”那一行，名字对得上时变成“给《关键词》加一个自己的版本”：它们的名字里也带着这段字，不算
const list = (page: Page) => page.getByRole("listbox", { name: "已经录过的" });
const rows = (page: Page) => list(page).getByRole("option");
const row = (page: Page, text: string) =>
  rows(page).filter({ hasText: text }).filter({ hasNotText: /新建|加一个自己的版本/ });
// 联想底下的“新建《关键词》”
const createRow = (page: Page, keyword: string) =>
  list(page).getByRole("option", { name: `新建《${keyword}》` });
const save = (page: Page) => page.getByRole("button", { name: "保存", exact: true });
/** 把 ISBN 写成带连字符的样子，书上印的就是这样 */
const hyphenated = (isbn: string) =>
  `${isbn.slice(0, 3)}-${isbn.slice(3, 5)}-${isbn.slice(5, 9)}-${isbn.slice(9, 12)}-${isbn.slice(12)}`;

test("按作者找：打作者的名字，他写的书都列出来，行上写明是按作者找到的", async ({ page }) => {
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(AUTHOR);
  // 书名里没有这段字的两本书，靠作者找到了；别人写的那本不在里面
  await expect(row(page, FIRST)).toContainText(`作者：${AUTHOR}`);
  await expect(row(page, SECOND)).toContainText(`作者：${AUTHOR}`);
  await expect(row(page, NOTES)).toHaveCount(0);
  // 点一行，选中的就是那本书，作者跟着带出来
  await row(page, FIRST).click();
  await expect(workCard(page)).toContainText(FIRST);
  await openDetails(page);
  await expect(brought(page, "author")).toContainText(AUTHOR);

  // 打的是书名：名字对得上，不用说按什么找到的
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(FIRST);
  await expect(row(page, FIRST)).not.toContainText("作者：");
  await expect(row(page, SECOND)).toHaveCount(0);
});

test("按 ISBN 找：连着写、带连字符都认；对上的排在最前面，点一行选中的就是那一版", async ({ page }) => {
  // 每次都重新打开表单：列表从空的开始等，上一轮的结果不算数
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(ISBN);
  // 书名里带着这串数字的那本按名字也对得上，排在后面；对上 ISBN 的只有一本，不重复列
  await expect(rows(page).first()).toContainText("ISBN 对上了");
  await expect(rows(page).first()).toContainText(FIRST);
  await expect(rows(page).nth(1)).toContainText(NOTES);
  await expect(rows(page).filter({ hasText: "ISBN 对上了" })).toHaveCount(1);
  await expect(row(page, FIRST)).toHaveCount(1);

  // 书上印的写法：按名字找对不上谁（书名里那串数字不带连字符），按 ISBN 照样对得上
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(hyphenated(ISBN));
  await expect(rows(page).first()).toContainText("ISBN 对上了");
  await expect(rows(page).first()).toContainText(FIRST);
  await expect(rows(page)).toHaveCount(2);
  await expect(createRow(page, hyphenated(ISBN))).toBeVisible();

  await rows(page).first().click();
  await expect(workCard(page)).toContainText(FIRST);
  await openDetails(page);
  await expect(brought(page, "isbn")).toContainText(ISBN);
});

test("位数对、但谁的 ISBN 都不是的号：只按名字找，找不到就是找不到", async ({ page }) => {
  await openForm(page, "category=book");
  const nobody = "9780000000000";
  await page.getByLabel("标题").fill(nobody);
  await expect(createRow(page, nobody)).toContainText("还没有录过");
  await expect(rows(page).filter({ hasText: "ISBN 对上了" })).toHaveCount(0);
});

test("第一次还没查完时先不出“新建”那一行：查到了，连着对得上的作品一起出来，出来就不挪", async ({ page }) => {
  await openForm(page, "category=book");
  // 把查询攥在手里：已经发出去了，先不放过去
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/lookup?*", async (route) => {
    await gate;
    await route.continue();
  });
  await page.getByLabel("标题").fill(AUTHOR);

  // 等得久了，列表里只有一行“正在找…”。没有“新建”可点：查到了对得上的作品，它们排在“新建”上面，
  // “新建”就得往下挪，正要点它的人会点空，或者点到挪过来的那一行
  await expect(list(page)).toContainText("正在找");
  await expect(list(page).getByRole("option")).toHaveCount(0);
  await expect(list(page).getByRole("button")).toHaveCount(0);

  // 放过去：对得上的作品和“新建”连着一起出来
  release();
  await expect(row(page, FIRST)).toBeVisible();
  await expect(row(page, SECOND)).toBeVisible();
  await expect(createRow(page, AUTHOR)).toBeVisible();
});

test("服务器迟迟不答：等一小会儿就当没找到，“新建”那一行照出，不停在“正在找…”", async ({ page }) => {
  await openForm(page, "category=book");
  // 请求收下了，永远不答
  await page.route("**/api/lookup?*", () => {
    /* 不答 */
  });
  const nobody = "9780000000002";
  await page.getByLabel("标题").fill(nobody);
  // 最多等 8 秒（见 use-work-lookup.ts 的 LOOKUP_LIMIT），加上停下来才去查的那 250 毫秒
  await expect(createRow(page, nobody)).toContainText("还没有录过", { timeout: 20_000 });
});

test("自己填的书也按 ISBN 找得到：填的时候带着连字符，找的时候连着打", async ({ page }) => {
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(OWN_TITLE);
  await createRow(page, OWN_TITLE).click();
  await openDetails(page);
  await page.getByLabel("作者").fill(OTHER_AUTHOR);
  await page.getByLabel("ISBN").fill(hyphenated(OWN_ISBN));
  await save(page).click();
  await expect(page).toHaveURL(ITEM_URL);

  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(OWN_ISBN);
  await expect(rows(page).first()).toContainText("ISBN 对上了");
  await expect(rows(page).first()).toContainText("自己录的");
  await expect(rows(page).first()).toContainText("1 个藏品");
  await rows(page).first().click();
  await expect(workCard(page)).toContainText(OWN_TITLE);
});

test("唱片的艺术家、游戏的开发商也一样；作者、开发商是在哪一类里就只在那一类里找", async ({ page }) => {
  await openForm(page, "category=music");
  await page.getByLabel("标题").fill(ARTIST);
  await expect(row(page, ALBUM)).toContainText(`艺术家：${ARTIST}`);

  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(DEVELOPER);
  await expect(row(page, GAME)).toContainText(`开发商：${DEVELOPER}`);

  // 书的表单里打开发商的名字找不到游戏：联想只在按这个模板记的东西里找
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(DEVELOPER);
  await expect(createRow(page, DEVELOPER)).toContainText("还没有录过");
});

test("关联作品的输入框也按作者找：打作者，列出他写的东西，说一声是按作者找到的", async ({ page }) => {
  await openForm(page, "category=book");
  const title = `按作者找的又一本 ${run}`;
  await page.getByLabel("标题").fill(title);
  await createRow(page, title).click();
  await openDetails(page);
  await page.getByRole("button", { name: "添加关联" }).click();

  const picker = page.getByPlaceholder("输入名字、作者来查找");
  await picker.fill(AUTHOR);
  const matches = page.getByRole("listbox", { name: "匹配的" }).getByRole("option");
  await expect(matches.filter({ hasText: FIRST })).toContainText(`作者：${AUTHOR}`);
  await matches.filter({ hasText: SECOND }).click();
  await expect(page.getByText(`《${SECOND}》`, { exact: true })).toBeVisible();
});

test("搜索容错与精确排位：多词、标点、重音、撇号、罗马数字互通，精确别名排在子串命中前面", async ({
  page,
}) => {
  const gowTitle = `God of War II ${run}`;
  const ow2Title = `Overwatch 2 ${run}`;
  const bg3Title = `Baldur's Gate III ${run}`;
  const pokeTitle = `Pokémon Red ${run}`;

  await importCatalog("games", [
    // gow2 热度更高，但别名是 GOW2；ow2 热度更低，但精确别名是 OW2
    catalogGame(`${stamp}11`, gowTitle, "PlayStation 2", { ratingCount: 500 }),
    catalogGame(`${stamp}12`, ow2Title, "PC", { ratingCount: 50 }),
    catalogGame(`${stamp}13`, bg3Title, "PC", { ratingCount: 300 }),
    catalogGame(`${stamp}14`, pokeTitle, "Game Boy", { ratingCount: 200 }),
  ]);

  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-search-aliases-"));
  const file = path.join(dir, "aliases.txt");
  try {
    await writeFile(
      file,
      [
        `${gowTitle} = 战神2测试${run}, GOW2${run}`,
        `${ow2Title} = 守望先锋2测试${run}, OW2${run}`,
        `${bg3Title} = 博德之门3测试${run}`,
        `${pokeTitle} = 宝可梦红测试${run}`,
      ].join("\n"),
    );
    await runScript("scripts/catalog-aliases.mts", ["--apply", file]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // 精确别名排在子串命中之前（OW2 排在 GOW2 前面，哪怕 GOW2 热度高 10 倍）
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(`ow2${run}`);
  await expect(rows(page).first()).toContainText(ow2Title);
  await expect(row(page, gowTitle)).toBeVisible();

  // 撇号 + 罗马数字互通：baldurs gate 3 命中 Baldur's Gate III
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(`baldurs gate 3 ${run}`);
  await expect(rows(page).first()).toContainText(bg3Title);

  // 拉丁重音折叠 + 多词标点容错：pokemon 与 宝可梦：红 都命中
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(`pokemon red ${run}`);
  await expect(rows(page).first()).toContainText(pokeTitle);

  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(`宝可梦：红测试${run}`);
  await expect(rows(page).first()).toContainText(pokeTitle);
});

