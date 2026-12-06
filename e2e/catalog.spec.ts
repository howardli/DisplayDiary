import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DATABASE_URL } from "../playwright.config";
import { solidPng } from "./images";
import { brought, closeFilters, login, logout, open, openDetails, openFilters, openForm, openSharedBox, sharedBox } from "./helpers";

// 每次运行用一个不一样的书名，这样反复跑也不会和上次的数据混在一起。
const stamp = Date.now();
const BOOK = `目录测试书 ${stamp.toString(36)}`;
const AUTHOR = `目录测试作者 ${stamp.toString(36)}`;
const ALBUM = `目录测试专辑 ${stamp.toString(36)}`;
const ALBUM_ARTIST = `目录测试歌手 ${stamp.toString(36)}`;
const RELEASES = `目录测试专辑的几个版本 ${stamp.toString(36)}`;
const RELEASES_ARTIST = `目录测试歌手乙 ${stamp.toString(36)}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

let itemUrl = "";
let albumUrl = "";

test.describe.configure({ mode: "serial" });

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

// 公共目录里的书在标题联想里的那一行：它在目录里有两个版本，联想里一个作品只占一行
const catalogBookOption = (page: Page) =>
  page.getByRole("option", { name: /2 个版本/ });

// 进了表单之后“你手里的是哪一个？”里的版本卡片
const versions = (page: Page) => page.getByRole("group", { name: "版本" });
const version = (page: Page, text: string) =>
  versions(page).getByRole("button", { name: new RegExp(text) });

// 表单里“形态”那一排：实体还是数字。收在“更多信息”里；选中的版本带着形态时不出这一排，改成带出来的那一项
const shape = (page: Page) => page.getByRole("radiogroup", { name: "形态" });

// 录入表单里的备注
const notes = (page: Page) => page.getByLabel("备注", { exact: true });

// 目录里的专辑在标题联想里的那一行：它只有一个版本，点一下就选中
const catalogAlbumOption = (page: Page, title: string) =>
  page.getByRole("option", { name: new RegExp(`${title}.*已有版本`) });

/** 走真实的导入脚本，连的是测试数据库，不碰开发数据。 */
async function importFromFile(script: string, file: string) {
  // 必须异步等它：封面所在的图片服务跑在这个进程里，同步等待的话它就没法应答了。
  await promisify(execFile)(
    process.execPath,
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", script, "--file", file],
    {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL, DATA_DIR: "data-test/media" },
    },
  );
}

test.beforeAll(async () => {
  // 封面从本地的图片服务上拿，不访问外网。
  const cover = solidPng(600, 900, [200, 60, 60]);
  const server: Server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "image/png" });
    response.end(cover);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  const coverUrl = `http://127.0.0.1:${port}/cover.png`;

  // 同一本书的两个版本：书名和作者一样，出版社和 ISBN 不同，导入后应该归到同一个作品下。
  // ISBN 是 13 位：978 开头，后面跟着这次运行的时间，免得和上次的撞上。
  const isbnPrefix = `978${String(stamp % 10_000_000_000).padStart(10, "0").slice(0, 9)}`;
  const books = [
    {
      subjectId: `${stamp}1`,
      title: BOOK,
      author: AUTHOR,
      publisher: "甲出版社",
      publishDate: "2001",
      isbn: `${isbnPrefix}1`,
      binding: "hardcover",
      coverUrl,
      votes: 12,
    },
    {
      subjectId: `${stamp}2`,
      title: BOOK,
      author: AUTHOR,
      publisher: "乙出版社",
      publishDate: "2008",
      isbn: `${isbnPrefix}2`,
      binding: "paperback",
      coverUrl,
      votes: 30,
    },
  ];

  // 目录里的专辑是一个作品，带一张封面和一个版本（文件里没带说明，版本上什么都没记）。
  const album = {
    subjectId: `${stamp}3`,
    title: ALBUM,
    artist: ALBUM_ARTIST,
    coverUrl,
    rating: 9.2,
    votes: 500,
  };

  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-catalog-"));
  try {
    const write = async (name: string, rows: unknown[]) => {
      const file = path.join(dir, name);
      await writeFile(file, JSON.stringify(rows));
      return file;
    };
    await importFromFile("scripts/catalog-books.mts", await write("books.json", books));
    // 同一张专辑的两个条目：标题、表演者、专辑类型一样，介质、发行日期和厂牌不同，导入后应该归到同一个作品下
    const releases = [
      {
        subjectId: `${stamp}4`,
        title: RELEASES,
        artist: RELEASES_ARTIST,
        descriptors: ["专辑", "CD"],
        releaseDate: "2001-09-14",
        label: "甲唱片",
        coverUrl,
        rating: 9.1,
        votes: 400,
      },
      {
        subjectId: `${stamp}5`,
        title: RELEASES,
        artist: RELEASES_ARTIST,
        descriptors: ["专辑", "LP"],
        releaseDate: "2011-05-03",
        label: "乙唱片",
        coverUrl,
        rating: 9.0,
        votes: 200,
      },
    ];
    await importFromFile("scripts/catalog-music.mts", await write("music.json", [album]));
    await importFromFile("scripts/catalog-music.mts", await write("releases.json", releases));
  } finally {
    await rm(dir, { recursive: true, force: true });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test.beforeEach(async ({ page }) => {
  await login(page);
});

test.afterEach(async ({ page }) => {
  // 页面可能已经跳走了，退出按钮不一定还在，找不到就跳过
  const logoutButton = page.getByRole("button", { name: "退出登录" });
  if (await logoutButton.isVisible().catch(() => false)) await logout(page);
});

test("录入时能选到公共目录里的版本，卡片用的是目录里的封面", async ({ page }) => {
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(BOOK);

  // 联想里这本书只有一行，点进去再挑是哪个版本
  await expect(catalogBookOption(page)).toContainText("2 个版本");
  await expect(catalogBookOption(page).locator("img")).toHaveAttribute("src", /^\/media\//);
  await catalogBookOption(page).click();

  // 目录里的两个版本各是一张卡片，都带着封面
  await expect(version(page, "出版社")).toHaveCount(2);
  const paperback = version(page, "乙出版社");
  await expect(paperback).toHaveAttribute("aria-label", "平装 · 乙出版社 · 2008");
  await expect(paperback.locator("img")).toHaveAttribute("src", /^\/media\//);
  // 挑好之前还不能保存
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeDisabled();

  await paperback.click();
  await expect(page.getByText("用的是已经录过的版本")).toBeVisible();
  // 作者和出版社都是目录里带出来的：和能填的字段是同一套，带着值，只能看。
  // 带出来了东西，所以“更多信息”自己就摊开着；作品是目录里的，关联不到别的作品上，所以没有“关联”
  await expect(brought(page, "author")).toContainText(AUTHOR);
  await expect(brought(page, "publisher")).toContainText("乙出版社");
  for (const key of ["author", "publisher", "format"]) {
    await expect(brought(page, key).locator("input, select, button, textarea")).toHaveCount(0);
  }
  await expect(page.getByLabel("作者")).toHaveCount(0);
  await expect(page.getByLabel("出版社")).toHaveCount(0);
  await expect(page.getByText("更多信息", { exact: true }).locator("..")).not.toContainText("关联");
  // 目录里的版本带着形态（实体），已经定了：它也是带出来的，不是能点的那一排
  await expect(brought(page, "format")).toContainText("实体");
  await expect(shape(page)).toHaveCount(0);
  await page.getByLabel("备注", { exact: true }).fill("书房 A 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  itemUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: BOOK, exact: true })).toBeVisible();
  // 没有照片，显示的是目录里的封面
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);
  await expect(fact(page, AUTHOR)).toBeVisible();
  await expect(fact(page, "乙出版社")).toBeVisible();

  // 共用的测试盒子里的卡片也有图
  await openSharedBox(page);
  const card = page.getByRole("link", { name: BOOK, exact: true });
  await expect(card).toHaveCount(1);
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
});

test("公共目录里的条目只能引用，改不了", async ({ page }) => {
  await open(page, `${new URL(itemUrl).pathname}/edit`);

  // 标题和作品、版本的信息都来自目录，这里只能看
  await expect(page.getByLabel("标题")).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("作者")).toHaveCount(0);
  await expect(page.getByLabel("出版社")).toHaveCount(0);
  await expect(page.getByText("来自公共目录", { exact: false })).toBeVisible();

  // 绕过界面上的只读，直接改标题再提交，服务器也不认
  const renamed = `${BOOK} 改名`;
  await page.getByLabel("标题").evaluate((element, value) => {
    const input = element as HTMLInputElement;
    input.readOnly = false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, renamed);

  // 备注照常能改
  await page.getByLabel("备注", { exact: true }).fill("书房 B 架");
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(itemUrl);
  // 标题还是目录里的，版本的信息也没变
  await expect(page.getByRole("heading", { level: 1, name: BOOK, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: renamed })).toHaveCount(0);
  await expect(fact(page, "书房 B 架")).toBeVisible();
  await expect(fact(page, "乙出版社")).toBeVisible();
});

test("删掉藏品后，公共目录里的条目和封面还在", async ({ page }) => {
  // 这件藏品在共用的测试盒子里：删掉以后回到那个盒子
  const box = `/boxes/${await sharedBox(page)}`;
  await open(page, itemUrl);
  const coverSrc = await page.locator("main img").first().getAttribute("src");

  await page.getByRole("button", { name: "删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page).toHaveURL((url) => url.pathname === box);

  // 目录里的两个版本还在，可以被别的藏品继续引用
  await openForm(page, "category=book");
  await page.getByLabel("标题").fill(BOOK);
  await catalogBookOption(page).click();
  await expect(version(page, "出版社")).toHaveCount(2);

  // 目录里的封面没有跟着藏品被删掉
  expect(coverSrc).not.toBeNull();
  const image = await page.request.get(coverSrc ?? "");
  expect(image.status()).toBe(200);
});

test("录入唱片时能选到目录里的专辑：选上就行，封面用的是专辑的", async ({ page }) => {
  await openForm(page, "category=music");
  await page.getByLabel("标题").fill(ALBUM);

  const option = catalogAlbumOption(page, ALBUM);
  await expect(option).toBeVisible();
  await expect(option.locator("img")).toHaveAttribute("src", /^\/media\//);
  await option.click();

  // 目录里的专辑只有一个版本，点一下就选中了它。艺术家是目录里带出来的：同一套字段，带着值，只能看；
  // 这个版本什么都没记，所以媒体格式不出。带出来了艺术家，“更多信息”自己就摊开着
  await expect(page.getByText("用的是已经录过的版本")).toBeVisible();
  await expect(brought(page, "artist")).toContainText(ALBUM_ARTIST);
  await expect(page.getByLabel("艺术家")).toHaveCount(0);
  await expect(page.getByLabel("媒体格式")).toHaveCount(0);

  // 这个版本没带形态，形态那一排两个都不选；选了一个，就不再是用着现成的版本，
  // 变成了在这个作品下填新版本：自己的版本，字段都能填
  const shapePicker = shape(page);
  await expect(shapePicker.getByRole("radio", { name: "实体" })).not.toBeChecked();
  await expect(shapePicker.getByRole("radio", { name: "数字" })).not.toBeChecked();
  await shapePicker.getByRole("radio", { name: "实体" }).click();
  await expect(shapePicker.getByRole("radio", { name: "实体" })).toBeChecked();
  await expect(page.getByText("用的是已经录过的版本")).toHaveCount(0);
  await expect(page.getByText("下的新版本")).toBeVisible();
  await page.getByLabel("媒体格式").selectOption("cd");
  await notes(page).fill("书房 C 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  albumUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: ALBUM, exact: true })).toBeVisible();
  // 没有照片，显示的是目录里的专辑封面
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);
  await expect(fact(page, ALBUM_ARTIST)).toBeVisible();
  await expect(fact(page, "CD")).toBeVisible();

  await openSharedBox(page);
  const card = page.getByRole("link", { name: ALBUM, exact: true });
  await expect(card).toHaveCount(1);
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
});

test("同一张专辑的几个条目归到一个作品下：录入时先挑是哪一个版本", async ({ page }) => {
  await openForm(page, "category=music");
  await page.getByLabel("标题").fill(RELEASES);

  // 联想里这张专辑只有一行，点进去再挑版本
  const option = page.getByRole("option", { name: new RegExp(`${RELEASES}.*2 个版本`) });
  await expect(option).toBeVisible();
  await option.click();

  // 两个条目各是一张卡片：介质、发行日期、厂牌都带着，封面也在
  await expect(version(page, "CD")).toHaveCount(1);
  await expect(version(page, "LP")).toHaveCount(1);
  await expect(version(page, "CD")).toHaveAttribute("aria-label", "CD · 2001-09-14 · 甲唱片");
  await expect(version(page, "LP")).toHaveAttribute("aria-label", "LP · 2011-05-03 · 乙唱片");
  await expect(version(page, "LP").locator("img")).toHaveAttribute("src", /^\/media\//);

  await version(page, "LP").click();
  await expect(page.getByText("用的是已经录过的版本")).toBeVisible();
  // 艺术家在作品上，两个版本共用；介质、发行日期、厂牌是这一个版本自己的
  await expect(brought(page, "artist")).toContainText(RELEASES_ARTIST);
  await expect(brought(page, "mediaFormat")).toContainText("LP");
  await expect(brought(page, "releaseDate")).toContainText("2011-05-03");
  await expect(brought(page, "label")).toContainText("乙唱片");
  await page.getByLabel("备注", { exact: true }).fill("书房 D 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: RELEASES, exact: true })).toBeVisible();
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);
  await expect(fact(page, RELEASES_ARTIST)).toBeVisible();
  await expect(fact(page, "LP")).toBeVisible();
  await expect(fact(page, "乙唱片")).toBeVisible();
});

test("引用了目录里的作品时标题只读，带出来的作品信息只能看，自己的版本照常能改", async ({ page }) => {
  await open(page, `${new URL(albumUrl).pathname}/edit`);

  await expect(page.getByLabel("标题")).toHaveAttribute("readonly", "");
  await expect(brought(page, "artist")).toContainText(ALBUM_ARTIST);
  await expect(page.getByLabel("艺术家")).toHaveCount(0);
  await expect(page.getByText("来自公共目录", { exact: false })).toBeVisible();

  // 版本是自己在作品下填的，照常能改；备注也是
  await page.getByLabel("媒体格式").selectOption("lp");
  await page.getByLabel("备注", { exact: true }).fill("书房 E 架");
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(albumUrl);
  await expect(fact(page, "LP")).toBeVisible();
  await expect(fact(page, "书房 E 架")).toBeVisible();
  // 艺术家还是目录里的
  await expect(fact(page, ALBUM_ARTIST)).toBeVisible();
});

test("删掉藏品后，目录里的作品和封面还在", async ({ page }) => {
  // 这件藏品在共用的测试盒子里：删掉以后回到那个盒子
  const box = `/boxes/${await sharedBox(page)}`;
  await open(page, albumUrl);
  const coverSrc = await page.locator("main img").first().getAttribute("src");

  await page.getByRole("button", { name: "删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page).toHaveURL((url) => url.pathname === box);

  // 目录里的作品还在，它的版本也还在，可以被别的藏品继续引用
  await openForm(page, "category=music");
  await page.getByLabel("标题").fill(ALBUM);
  await expect(catalogAlbumOption(page, ALBUM)).toBeVisible();

  // 目录里的封面没有跟着藏品被删掉
  expect(coverSrc).not.toBeNull();
  const image = await page.request.get(coverSrc ?? "");
  expect(image.status()).toBe(200);
});

test("自己新建的类别用书籍的模板，也能搜到目录里的东西", async ({ page }) => {
  const name = `画册 ${stamp.toString(36)}`;

  await openForm(page);
  await page.getByRole("button", { name: "新建类别" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByLabel("模板").selectOption({ label: "书籍" });
  await dialog.getByRole("button", { name: "新建", exact: true }).click();
  await expect(dialog).toBeHidden();

  // 新建的类别选好了，用的是书籍的模板：字段和“书籍”一样（都是选填的），标题联想里也有目录里的书
  await expect(page.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
  await openDetails(page);
  await expect(page.getByLabel("作者")).toBeVisible();
  await page.getByLabel("标题").fill(BOOK);
  await expect(catalogBookOption(page)).toContainText("2 个版本");

  await page.getByLabel("标题").fill(`${name} 里的书`);
  await page.getByLabel("作者").fill("某人");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  await expect(fact(page, "某人")).toBeVisible();

  // 筛选面板里有这个类别
  await open(page, "/");
  await openFilters(page);
  await page.getByRole("combobox", { name: "类别" }).selectOption({ label: name });
  await closeFilters(page);
  await expect(page.getByRole("link", { name: `${name} 里的书` })).toHaveCount(1);
});
