import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Page } from "./test";
import { photo, solidPng } from "./images";
import {
  brought,
  imageServer,
  nameBox,
  open,
  openAdd,
  openDetails,
  openForm,
  openSharedBox,
  runScript,
  searchBox,
  sharedBox,
  visibleMain,
  workCard,
} from "./helpers";
import { catalogGame, importCatalog, pickFromCatalog } from "./fixtures";

// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const stamp = Date.now();
const run = stamp.toString(36);
const ALBUM = `添加测试专辑 ${run}`;
const ARTIST = `添加测试歌手 ${run}`;
const GAME = `添加测试游戏 ${run}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

/** 添加页搜索框下面联想出来的那一行。 */
const option = (page: Page, text: string | RegExp) =>
  page.getByRole("option", { name: text }).filter({ visible: true });

test.beforeAll(async () => {
  // 目录里的专辑和游戏走真实的导入脚本，专辑的封面从本地的图片服务上拿，不访问外网。
  // 这个游戏从目录里选，所以先进公共目录
  const covers = await imageServer(solidPng(600, 600, [60, 120, 200]));

  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-add-"));
  try {
    const file = path.join(dir, "album.json");
    await writeFile(
      file,
      JSON.stringify([
        {
          subjectId: `${stamp}9`,
          title: ALBUM,
          artist: ARTIST,
          coverUrl: `${covers.base}/cover.png`,
          rating: 9,
          votes: 300,
        },
      ]),
    );
    await runScript("scripts/catalog-music.mts", ["--file", file]);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await covers.close();
  }
  await importCatalog("games", [catalogGame(`${stamp}9`, GAME, "Nintendo Switch")]);
});

test("录入只能从盒子里进：盒子页的“录入”带着这个盒子到添加页，表头没有录入", async ({ page }) => {
  // 录入只能在盒子里进行，所以表头上没有它
  await open(page, "/");
  await expect(page.getByRole("banner").getByRole("link", { name: "录入", exact: true })).toHaveCount(0);

  const boxPath = `/boxes/${await sharedBox(page)}`;
  await open(page, boxPath);
  await page.getByRole("link", { name: "录入", exact: true }).click();
  await expect(page).toHaveURL(/\/add\?box=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "添加藏品" })).toBeVisible();
  // 标题下写着新录的东西放进哪个盒子；返回回这个盒子
  await expect(page.getByText("录到「测试盒子」", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "返回" })).toHaveAttribute("href", boxPath);

  // 没有扫码的入口，只剩拍照和手动填写两条路，都带着盒子走
  await expect(page.getByRole("link", { name: /扫码/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /手动填写/ })).toHaveAttribute(
    "href",
    new RegExp(`^/items/new\\?box=${await sharedBox(page)}$`),
  );
  await expect(page.getByRole("button", { name: /拍照/ })).toBeVisible();
});

test("跨着所有类别搜，选一个目录里的专辑，信息都是现成的", async ({ page }) => {
  await openAdd(page);
  await searchBox(page).fill(ALBUM);
  // 每一行标明是哪一类。目录里的专辑只有一个版本，这一行就是它，点一下直接选用
  const album = option(page, new RegExp(`${ALBUM}.*已有版本`));
  await expect(album).toContainText("唱片");
  await album.click();

  await expect(page).toHaveURL(/\/items\/new\?.*edition=[0-9a-f-]{36}/);
  // 最上面是一张作品卡：封面、标题、艺术家，还有一句可以换一个
  // 作者在卡片上有一次，带出来的那一格还有一次：认卡片上的，限定在卡片里找
  const main = visibleMain(page);
  const card = workCard(page);
  await expect(card.getByText(ALBUM, { exact: true })).toBeVisible();
  await expect(card.getByText(ARTIST)).toBeVisible();
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
  await expect(card.getByText("来自公共目录", { exact: false })).toBeVisible();
  await expect(card.getByRole("link", { name: "不是它？重新搜" })).toBeVisible();
  // 作品的信息是目录里带出来的：同一套字段，带着值，只能看，收在“更多信息”最底下的“目录里的资料”里。
  // 一开始是收着的：选了目录里的东西，页面上只留一张作品卡，不把一长串只读的字段摊在人面前。
  // 这个版本什么都没记，所以版本那一组里只有形态
  const details = main.locator("details");
  await expect(details).not.toHaveAttribute("open");
  await expect(details).toContainText("艺术家");
  await expect(details).toContainText("形态、盒子、标签");
  await openDetails(page);
  await expect(brought(page, "artist")).toContainText(ARTIST);
  await expect(brought(page, "artist").locator("input, select, button, textarea")).toHaveCount(0);
  await expect(page.getByLabel("艺术家")).toHaveCount(0);
  await expect(page.getByLabel("媒体格式")).toHaveCount(0);
  // 形态记在藏品层，默认先选实体，随时可切数字
  const shape = page.getByRole("radiogroup", { name: "形态" });
  await expect(shape.getByRole("radio", { name: "实体" })).toBeChecked();
  await expect(shape.getByRole("radio", { name: "数字" })).not.toBeChecked();
  await expect(shape.getByRole("radio", { name: "数字" })).toBeEnabled();

  // 目录里有封面了，自己手里这一份的照片照样能加：照片那一条一直摆在那儿，不用先问一句
  await expect(main.getByRole("group", { name: "照片" })).toBeVisible();
  await page.locator("main input[type=file]").filter({ visible: true }).setInputFiles(photo(0));
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeEnabled();

  await page.getByRole("button", { name: "保存并再搜一个", exact: true }).click();

  // 回到添加页，浮一条提示，点“查看”能回到刚存好的那一件
  await expect(page).toHaveURL(/\/add(\?|$)/);
  await expect(page.getByText(`已保存《${ALBUM}》`)).toBeVisible();
  await page.getByRole("button", { name: "查看", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(visibleMain(page).getByText(ARTIST)).toBeVisible();
  // 默认选了实体，详情页上带着实体的标记
  await expect(visibleMain(page).getByText("实体", { exact: true }).first()).toBeVisible();
});

test("搜到录过的版本时提醒一声，照样能再录一份", async ({ page }) => {
  await openForm(page, "category=game");
  await pickFromCatalog(page, GAME);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const first = page.url();

  // 再从添加页搜它：录过的版本也在联想里（跨类别时每行最后还标着是哪一类）
  await openAdd(page);
  await searchBox(page).fill(GAME);
  await expect(option(page, /1 个藏品/)).toContainText("游戏");
  await option(page, /1 个藏品/).click();
  const main = visibleMain(page);
  await expect(main.getByText(/已经收过 1 份/)).toBeVisible();
  await expect(main.getByRole("link", { name: "看一看" })).toHaveAttribute(
    "href",
    new URL(first).pathname,
  );
  // 你手里这一份的事都写在备注里，它就在明面上，不用点开“更多信息”
  await page.getByLabel("备注", { exact: true }).fill("书房 F 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  expect(page.url()).not.toBe(first);
  await open(page, `/?q=${encodeURIComponent(GAME)}`);
  await expect(page.getByRole("link", { name: GAME })).toHaveCount(2);
});

test("搜索没找到就带着关键词去新建", async ({ page }) => {
  const name = `没见过的东西 ${run}`;
  await openAdd(page);
  await searchBox(page).fill(name);
  await expect(option(page, new RegExp(`新建《${name}》`))).toContainText("还没有录过");
  await option(page, new RegExp(`新建《${name}》`)).click();

  await expect(page).toHaveURL(
    (url) => new URL(url).pathname === "/items/new" && new URL(url).searchParams.get("q") === name,
  );
  await expect(nameBox(page)).toHaveValue(name);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
});

test("拍照入口：先拍下来再起名，保存之后能接着拍下一个", async ({ page }) => {
  const first = `拍下来的杯子 ${run}`;
  const second = `拍下来的盘子 ${run}`;
  await openAdd(page);
  await page.locator("main input[type=file]").setInputFiles(photo(1));

  // 拍完就进了表单，照片在最上面，已经传好
  await expect(page).toHaveURL(/\/items\/new\?entry=photo&photos=[0-9a-f-]{36}/);
  await expect(page.locator("main ul li img").filter({ visible: true })).toHaveAttribute(
    "src",
    /^\/media\//,
  );
  await expect(page.getByRole("group", { name: "照片" }).filter({ visible: true })).toBeVisible();
  await nameBox(page).fill(first);

  await page.getByRole("button", { name: "保存并再拍一个", exact: true }).click();

  // 回到一张干净的表单，上一件存好了
  await expect(page).toHaveURL(/\/items\/new\?entry=photo(&|$)/);
  await expect(page.getByText(`已保存《${first}》`)).toBeVisible();
  await expect(nameBox(page)).toHaveValue("");
  await expect(page.locator("main ul li img").filter({ visible: true })).toHaveCount(0);

  // 再来一个
  await nameBox(page).fill(second);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: second })).toBeVisible();

  // 拍照进表单的东西落在进来的那个盒子里
  await openSharedBox(page);
  await expect(page.getByRole("link", { name: first })).toHaveCount(1);
  await expect(page.getByRole("link", { name: second })).toHaveCount(1);
});

test("填到一半想去目录里找，拍好的照片和名字都跟着走", async ({ page }) => {
  await openForm(page);
  await page.locator("main input[type=file]").filter({ visible: true }).setInputFiles(photo(2));
  await expect(page.locator("main ul li img").filter({ visible: true })).toHaveAttribute(
    "src",
    /^\/media\//,
  );
  await nameBox(page).fill(ALBUM.slice(0, 6));

  await page.getByRole("link", { name: "搜一下目录" }).click();
  await expect(page).toHaveURL(/\/add\?photos=[0-9a-f-]{36}/);
  await expect(visibleMain(page).getByText(/带着 1 张已经拍好的照片/)).toBeVisible();
  await expect(searchBox(page)).toHaveValue(ALBUM.slice(0, 6));
  await searchBox(page).fill(ALBUM);
  // 前面的用例已经给这张专辑录过一张 CD。只有一个版本的作品在联想里只占一行，就是那个版本，点一下直接选中
  await option(page, new RegExp(`${ALBUM}.*1 个藏品`)).click();

  // 回到表单：作品是选中的那个，照片还在
  await expect(page).toHaveURL(/\/items\/new\?.*photos=[0-9a-f-]{36}/);
  const main = visibleMain(page);
  await expect(main.getByText(ALBUM, { exact: true })).toBeVisible();
  await expect(main.locator("ul li img")).toHaveCount(1);
  // 作品卡带着封面，照片已经拍过了，所以照片还是摊开在最上面，不用先问一句要不要加
  await expect(main.getByText(/要加自己的照片吗/)).toHaveCount(0);
  await expect(main.locator("form > div").first()).toContainText("照片");
});

test("手动填写从一张空表单开始，能连录多件且每件存完表单清干净", async ({ page }) => {
  const first = `手动连录甲 ${run}`;
  const second = `手动连录乙 ${run}`;
  const third = `手动连录丙 ${run}`;
  await openAdd(page);
  await page.getByRole("link", { name: /手动填写/ }).click();
  await expect(page).toHaveURL(/\/items\/new\?box=[0-9a-f-]{36}$/);
  await expect(nameBox(page)).toBeVisible();

  await nameBox(page).fill(first);
  await page.getByRole("button", { name: "保存并再录一个", exact: true }).click();
  await expect(page).toHaveURL(/\/items\/new\?box=[0-9a-f-]{36}$/);
  await expect(page.getByText(`已保存《${first}》`)).toBeVisible();
  await expect(nameBox(page)).toHaveValue("");

  // 同一个表单页连录第二件：表单再次清空，提示照常出现
  await nameBox(page).fill(second);
  await page.getByRole("button", { name: "保存并再录一个", exact: true }).click();
  await expect(page.getByText(`已保存《${second}》`)).toBeVisible();
  await expect(nameBox(page)).toHaveValue("");

  // 第三件直接保存，进入详情页
  await nameBox(page).fill(third);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: third })).toBeVisible();
});
