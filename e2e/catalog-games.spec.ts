import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DATABASE_URL, E2E_DATA_DIR } from "../playwright.config";
import { solidPng } from "./images";
import { login, logout, open } from "./helpers";

type Rgb = [number, number, number];

// 每次运行用一个不一样的游戏名，这样反复跑也不会和上次的数据混在一起。
const stamp = Date.now();
const GAME = `目录测试游戏 ${stamp.toString(36)}`;
const DEVELOPER = `目录测试开发商 ${stamp.toString(36)}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

// 同一个游戏在 6 个平台上，每个平台有日版和美版两个地区的封面：一共 12 个版本，
// 比联想列表原先一次只列的 8 条多，排在后面的平台以前是找不到的。
const PLATFORMS = [
  ["Nintendo Switch", "Switch"],
  ["Sony Playstation 5", "PS5"],
  ["Sony Playstation 4", "PS4"],
  ["Microsoft Xbox One", "Xbox One"],
  ["Windows", "PC"],
  ["Nintendo 3DS", "3DS"],
] as const;

/** 一份 LaunchBox 数据：上面的那些条目。换了新的数据时在此基础上改。 */
function games(base: string) {
  return PLATFORMS.flatMap(([platform], index) => [
    {
      databaseId: `${stamp}${index}`,
      name: GAME,
      platform,
      releaseDate: "2015-05-19",
      developer: DEVELOPER,
      publisher: "测试发行商",
      ratingCount: 100 - index * 10,
      covers: [
        { region: "Japan", url: `${base}/jp.png` },
        { region: "North America", url: `${base}/us.png` },
      ],
    },
  ]);
}

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

/** 联想列表里某个游戏的一个版本，比如“Switch · 日版”。 */
const version = (page: Page, text: string) =>
  page.getByRole("option").filter({ hasText: GAME }).filter({ hasText: text });

const coverSrc = (page: Page) => page.locator("main img").first();

/** 联想列表里某个版本的封面地址：重新下载过的话地址会变，没动过就不会变。 */
const thumbOf = (page: Page, text: string) => version(page, text).locator("img").getAttribute("src");

/**
 * 封面从本地的图片服务上拿，不访问外网。日版、美版、换了图的日版是三张不一样的图。
 */
async function startCoverServer() {
  const colors: Record<string, Rgb> = {
    "/jp.png": [200, 60, 60],
    "/jp2.png": [60, 200, 60],
  };
  const server: Server = createServer((request, response) => {
    response.writeHead(200, { "content-type": "image/png" });
    response.end(solidPng(600, 900, colors[request.url ?? ""] ?? [60, 60, 200]));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** 走真实的导入脚本，连的是测试数据库，不碰开发数据。交回它打印的话。 */
async function importFromJson(rows: unknown[], flags: string[] = []) {
  // 必须异步等它：封面所在的图片服务跑在这个进程里，同步等待的话它就没法应答了。
  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-catalog-games-"));
  try {
    const file = path.join(dir, "games.json");
    await writeFile(file, JSON.stringify(rows));
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        "scripts/catalog-games.mts",
        "--file",
        file,
        ...flags,
      ],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL, DATA_DIR: E2E_DATA_DIR },
      },
    );
    return stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// 封面的地址前后要一致，刷新才会认得出“还是原来那张”，所以这个图片服务开到全部测试结束才关
let covers: { base: string; close: () => Promise<void> } | undefined;

test.beforeAll(async () => {
  covers = await startCoverServer();
  await importFromJson(games(covers.base));
});

test.afterAll(async () => {
  await covers?.close();
});

test.beforeEach(async ({ page }) => {
  await login(page);
});

test.afterEach(async ({ page }) => {
  // 页面可能已经跳走了，退出按钮不一定还在，找不到就跳过
  const logoutButton = page.getByRole("button", { name: "退出登录" });
  if (await logoutButton.isVisible().catch(() => false)) await logout(page);
});

test("同一个游戏在各个平台、各个地区的版本都列得出来，各有各的封面", async ({ page }) => {
  await open(page, "/items/new?category=game");
  await page.getByLabel("标题").fill(GAME);

  // 12 个版本都在，排在最后的 3DS 也没有被截掉
  await expect(page.getByRole("option").filter({ hasText: " 个藏品" })).toHaveCount(12);
  for (const [, label] of PLATFORMS) {
    await expect(version(page, `${label} · 日版`)).toBeVisible();
    await expect(version(page, `${label} · 美版`)).toBeVisible();
  }

  // 日版和美版的封面不是同一张
  const japanese = await thumbOf(page, "Switch · 日版");
  const american = await thumbOf(page, "Switch · 美版");
  expect(japanese).toMatch(/^\/media\//);
  expect(american).toMatch(/^\/media\//);
  expect(japanese).not.toBe(american);

  // 在这个作品下自己新增版本时用得上作品的封面
  const underWork = page.getByRole("option", { name: `在《${GAME}》下新增版本` });
  await expect(underWork.locator("img")).toHaveAttribute("src", /^\/media\//);
});

test("选中哪个版本，平台、地区和封面就都是那个版本的", async ({ page }) => {
  /** 选一个版本存下来，回到它的详情页。 */
  const save = async (text: string) => {
    await open(page, "/items/new?category=game");
    await page.getByLabel("标题").fill(GAME);
    await version(page, text).click();
    await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText(text);
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page).toHaveURL(ITEM_URL);
    await expect(page.getByRole("heading", { level: 1, name: GAME, exact: true })).toBeVisible();
  };

  await save("Switch · 日版");
  // 开发商、平台、地区、发行日期和形态都是目录里的，不用自己填
  await expect(fact(page, DEVELOPER)).toBeVisible();
  await expect(fact(page, "Switch")).toBeVisible();
  await expect(fact(page, "日版")).toBeVisible();
  await expect(fact(page, "2015-05-19")).toBeVisible();
  await expect(fact(page, "实体")).toBeVisible();
  await expect(coverSrc(page)).toHaveAttribute("src", /^\/media\//);
  const japaneseCover = await coverSrc(page).getAttribute("src");

  // 换一个平台、一个地区，是另一个版本，封面也不一样
  await save("Xbox One · 美版");
  await expect(fact(page, "Xbox One")).toBeVisible();
  await expect(fact(page, "美版")).toBeVisible();
  await expect(fact(page, "日版")).toHaveCount(0);
  await expect(coverSrc(page)).toHaveAttribute("src", /^\/media\//);
  expect(await coverSrc(page).getAttribute("src")).not.toBe(japaneseCover);
});

test("换了新的数据后刷新：变了资料或封面的更新，没变的原样不动", async ({ page }) => {
  // 先记下刷新前的样子
  await open(page, "/items/new?category=game");
  await page.getByLabel("标题").fill(GAME);
  const japaneseBefore = await thumbOf(page, "Switch · 日版");
  const americanBefore = await thumbOf(page, "Switch · 美版");
  const playstationBefore = await thumbOf(page, "PS5 · 日版");

  // 新的一份数据：Switch 上换了日版的封面、改了发行日期，别的条目都没变。
  // 多出来的那一个条目是新的游戏，刷新不去导它。
  if (!covers) throw new Error("封面的图片服务没有开起来");
  const [switchVersion, ...rest] = games(covers.base);
  if (!switchVersion) throw new Error("测试数据里没有 Switch 的条目");
  const output = await importFromJson(
    [
      {
        ...switchVersion,
        releaseDate: "2016-06-16",
        covers: [
          { region: "Japan", url: `${covers.base}/jp2.png` },
          { region: "North America", url: `${covers.base}/us.png` },
        ],
      },
      ...rest,
      {
        databaseId: `${stamp}99`,
        name: `刷新时新出现的游戏 ${stamp.toString(36)}`,
        platform: "Nintendo Switch",
        covers: [{ region: "Japan", url: `${covers.base}/jp.png` }],
      },
    ],
    ["--refresh"],
  );
  // 变了的只有 Switch 的两个版本，其余 10 个没动；新出现的那个游戏不导
  expect(output).toMatch(/新导入 0 个版本，更新 2 个版本，10 个版本没有变化/);
  // 重新下载的只有换了图的那一张
  expect(output.match(/换上了新的封面/g)).toHaveLength(1);

  await open(page, "/items/new?category=game");
  await page.getByLabel("标题").fill(GAME);
  // 换了图的日版重新下载了，地址变了；没变的两个原样不动
  expect(await thumbOf(page, "Switch · 日版")).not.toBe(japaneseBefore);
  expect(await thumbOf(page, "Switch · 美版")).toBe(americanBefore);
  expect(await thumbOf(page, "PS5 · 日版")).toBe(playstationBefore);
  // 新出现的游戏没有被导进来
  await expect(page.getByRole("option").filter({ hasText: " 个藏品" })).toHaveCount(12);

  // 改过的发行日期跟着更新了
  await version(page, "Switch · 美版").click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, "2016-06-16")).toBeVisible();
});
