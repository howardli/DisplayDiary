import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DATABASE_URL } from "../playwright.config";
import { solidPng } from "./images";
import { login, logout, open } from "./helpers";

// 每次运行用一个不一样的书名，这样反复跑也不会和上次的数据混在一起。
const stamp = Date.now();
const BOOK = `目录测试书 ${stamp.toString(36)}`;
const AUTHOR = `目录测试作者 ${stamp.toString(36)}`;
const ALBUM = `目录测试专辑 ${stamp.toString(36)}`;
const ALBUM_ARTIST = `目录测试歌手 ${stamp.toString(36)}`;
const MOVIE = `目录测试电影 ${stamp.toString(36)}`;
const MOVIE_DIRECTOR = `目录测试导演 ${stamp.toString(36)}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

let itemUrl = "";
let albumUrl = "";
let movieUrl = "";

test.describe.configure({ mode: "serial" });

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

// 公共目录里的版本在标题联想里的那一行
const catalogOption = (page: Page) =>
  page.getByRole("option", { name: /出版社 · \d{4} · \d+ 个藏品$/ });

// 公共目录里的作品在标题联想里的那一行
const catalogWorkOption = (page: Page, title: string) =>
  page.getByRole("option", { name: `在《${title}》下新增版本` });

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
      publishYear: 2001,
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
      publishYear: 2008,
      isbn: `${isbnPrefix}2`,
      binding: "paperback",
      coverUrl,
      votes: 30,
    },
  ];

  // 目录里的专辑和电影是作品，不是版本，各带一张封面
  const album = {
    subjectId: `${stamp}3`,
    title: ALBUM,
    artist: ALBUM_ARTIST,
    coverUrl,
    rating: 9.2,
    votes: 500,
  };
  const movie = {
    subjectId: `${stamp}4`,
    title: MOVIE,
    director: MOVIE_DIRECTOR,
    originalTitle: "Catalog Test Movie",
    year: 1999,
    countries: ["美国"],
    genres: ["剧情"],
    coverUrl,
    rating: 9,
    votes: 300,
  };

  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-catalog-"));
  try {
    const write = async (name: string, rows: unknown[]) => {
      const file = path.join(dir, name);
      await writeFile(file, JSON.stringify(rows));
      return file;
    };
    await importFromFile("scripts/catalog-books.mts", await write("books.json", books));
    await importFromFile("scripts/catalog-music.mts", await write("music.json", [album]));
    await importFromFile("scripts/catalog-movies.mts", await write("movies.json", [movie]));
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
  await open(page, "/items/new?category=book");
  await page.getByLabel("标题").fill(BOOK);

  // 目录里的两个版本都在，带着封面。评价人数多的那个版本的作品排在前面。
  await expect(catalogOption(page)).toHaveCount(2);
  const option = catalogOption(page).filter({ hasText: "乙出版社" });
  await expect(option.locator("img")).toHaveAttribute("src", /^\/media\//);

  await option.click();
  await expect(page.getByText("用的是已经录过的版本")).toBeVisible();
  // 作者和出版社都是目录里的，不用自己填
  await expect(page.getByLabel("作者")).toHaveCount(0);
  await expect(page.getByLabel("出版社")).toHaveCount(0);
  await page.getByLabel("存放位置").fill("书房 A 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  itemUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: BOOK, exact: true })).toBeVisible();
  // 没有照片，显示的是目录里的封面
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);
  await expect(fact(page, AUTHOR)).toBeVisible();
  await expect(fact(page, "乙出版社")).toBeVisible();

  // 网格里的卡片也有图
  await open(page, "/");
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

  // 藏品这一层照常能改
  await page.getByLabel("存放位置").fill("书房 B 架");
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(itemUrl);
  // 标题还是目录里的，版本的信息也没变
  await expect(page.getByRole("heading", { level: 1, name: BOOK, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: renamed })).toHaveCount(0);
  await expect(fact(page, "书房 B 架")).toBeVisible();
  await expect(fact(page, "乙出版社")).toBeVisible();
});

test("删掉藏品后，公共目录里的条目和封面还在", async ({ page }) => {
  await open(page, itemUrl);
  const coverSrc = await page.locator("main img").first().getAttribute("src");

  await page.getByRole("button", { name: "删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page).toHaveURL(/\/$/);

  // 目录里的两个版本还在，可以被别的藏品继续引用
  await open(page, "/items/new?category=book");
  await page.getByLabel("标题").fill(BOOK);
  await expect(catalogOption(page)).toHaveCount(2);

  // 目录里的封面没有跟着藏品被删掉
  expect(coverSrc).not.toBeNull();
  const image = await page.request.get(coverSrc ?? "");
  expect(image.status()).toBe(200);
});

test("录入唱片时能选到目录里的专辑，艺术家已经填好，卡片用的是专辑封面", async ({ page }) => {
  await open(page, "/items/new?category=music");
  await page.getByLabel("标题").fill(ALBUM);

  const option = catalogWorkOption(page, ALBUM);
  await expect(option).toBeVisible();
  await expect(option.locator("img")).toHaveAttribute("src", /^\/media\//);
  await option.click();

  await expect(page.getByText("下的新版本")).toBeVisible();
  // 艺术家是目录里的，不用自己填。是 CD 还是黑胶是自己的事，照常要选
  await expect(page.getByLabel("艺术家")).toHaveCount(0);
  await page.getByLabel("媒体格式").selectOption("cd");
  await page.getByLabel("存放位置").fill("书房 C 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  albumUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: ALBUM, exact: true })).toBeVisible();
  // 没有照片，显示的是目录里的专辑封面
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);
  await expect(fact(page, ALBUM_ARTIST)).toBeVisible();
  await expect(fact(page, "CD")).toBeVisible();

  await open(page, "/");
  const card = page.getByRole("link", { name: ALBUM, exact: true });
  await expect(card).toHaveCount(1);
  await expect(card.locator("img")).toHaveAttribute("src", /^\/media\//);
});

test("录入电影时能选到目录里的电影，导演和年份已经填好", async ({ page }) => {
  await open(page, "/items/new?category=movie");
  await page.getByLabel("标题").fill(MOVIE);
  await catalogWorkOption(page, MOVIE).click();

  await expect(page.getByLabel("导演")).toHaveCount(0);
  await page.getByLabel("介质").selectOption("blu-ray");
  await page.getByLabel("存放位置").fill("书房 D 架");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await expect(page).toHaveURL(ITEM_URL);
  movieUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: MOVIE, exact: true })).toBeVisible();
  await expect(page.locator("main img").first()).toHaveAttribute("src", /^\/media\//);
  await expect(fact(page, MOVIE_DIRECTOR)).toBeVisible();
  await expect(fact(page, "Catalog Test Movie")).toBeVisible();
  await expect(fact(page, "1999")).toBeVisible();
  await expect(fact(page, "剧情")).toBeVisible();
});

test("引用了目录里的作品时标题只读，作品的信息不显示，自己的版本照常能改", async ({
  page,
}) => {
  await open(page, `${new URL(albumUrl).pathname}/edit`);

  await expect(page.getByLabel("标题")).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("艺术家")).toHaveCount(0);
  await expect(page.getByText("来自公共目录", { exact: false })).toBeVisible();

  // 版本是自己的，可以改；藏品这一层也照常能改
  await page.getByLabel("媒体格式").selectOption("lp");
  await page.getByLabel("存放位置").fill("书房 E 架");
  await page.getByRole("button", { name: "保存修改" }).click();

  await expect(page).toHaveURL(albumUrl);
  await expect(fact(page, "LP")).toBeVisible();
  await expect(fact(page, "书房 E 架")).toBeVisible();
  // 艺术家还是目录里的
  await expect(fact(page, ALBUM_ARTIST)).toBeVisible();
});

test("删掉藏品后，目录里的作品和封面还在", async ({ page }) => {
  await open(page, movieUrl);
  const coverSrc = await page.locator("main img").first().getAttribute("src");

  await page.getByRole("button", { name: "删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page).toHaveURL(/\/$/);

  // 目录里的作品还在，可以被别的藏品继续引用
  await open(page, "/items/new?category=movie");
  await page.getByLabel("标题").fill(MOVIE);
  await expect(catalogWorkOption(page, MOVIE)).toBeVisible();

  // 目录里的封面没有跟着藏品被删掉
  expect(coverSrc).not.toBeNull();
  const image = await page.request.get(coverSrc ?? "");
  expect(image.status()).toBe(200);
});
