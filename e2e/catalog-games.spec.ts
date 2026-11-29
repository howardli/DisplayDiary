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

// 同一个游戏在 6 个平台上，每个平台有日版和美版两个地区的封面：一共 12 个版本。
// 超过 8 个，所以选版本的地方会出一排筛选标签。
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

/** 联想里这个游戏的那一行。一个作品只占一行，上面写着它有几个版本。（底下“新建”那一行也带着游戏名，所以按“个版本”认） */
const workRow = (page: Page) => page.getByRole("option").filter({ hasText: "12 个版本" });

/** 进了表单之后“你手里的是哪一个？”那一片。 */
const chooser = (page: Page) => page.getByRole("group", { name: "版本" });

/** 其中的一个版本，比如“Switch · 日版”。 */
const version = (page: Page, text: string) =>
  chooser(page).getByRole("button", { name: text, exact: true });

// 最后一张是“自己填一个新版本”，不算版本
const versionCards = (page: Page) =>
  chooser(page).getByRole("button").filter({ hasNotText: "自己填一个新版本" });

const coverSrc = (page: Page) => page.locator("main img").first();

/** 某个版本卡片上的封面地址：重新下载过的话地址会变，没动过就不会变。 */
const thumbOf = async (page: Page, text: string) => {
  await expect(version(page, text)).toBeVisible();
  return version(page, text).locator("img").getAttribute("src");
};

/** 从录入表单一路走到“你手里的是哪一个？”。 */
async function openChooser(page: Page) {
  await open(page, "/items/new?category=game");
  await page.getByLabel("标题").fill(GAME);
  await expect(workRow(page)).toContainText("12 个版本");
  await workRow(page).click();
  await expect(chooser(page)).toBeVisible();
}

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

/** 走真实的导入脚本，连的是测试数据库，不碰开发数据。交回它打印的话。names 是按名单导时用的名单，一行一个。 */
async function importFromJson(rows: unknown[], flags: string[] = [], names?: string[]) {
  // 必须异步等它：封面所在的图片服务跑在这个进程里，同步等待的话它就没法应答了。
  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-catalog-games-"));
  try {
    const file = path.join(dir, "games.json");
    await writeFile(file, JSON.stringify(rows));
    const nameFlags: string[] = [];
    if (names) {
      const list = path.join(dir, "names.txt");
      await writeFile(list, names.join("\n"));
      nameFlags.push("--names", list);
    }
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        "scripts/catalog-games.mts",
        "--file",
        file,
        ...flags,
        ...nameFlags,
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

test("联想里一个作品只占一行；各个平台、各个地区的版本在表单里各是一张卡片，各有各的封面", async ({
  page,
}) => {
  await open(page, "/items/new?category=game");
  await page.getByLabel("标题").fill(GAME);

  // 联想里只有这个游戏的一行和底下的“新建”，不再一个版本一行（表单里的下拉框也有 option，所以只数联想列表）
  const listbox = page.getByRole("listbox", { name: "已经录过的作品" });
  await expect(workRow(page)).toContainText("12 个版本");
  await expect(listbox.getByRole("option")).toHaveCount(2);
  await workRow(page).click();

  // 12 个版本都是卡片，排在最后的 3DS 也在
  await expect(versionCards(page)).toHaveCount(12);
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

  // 挑好之前不能保存；也可以不挑，自己填一个新版本
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeDisabled();
  await expect(chooser(page).getByRole("button", { name: "自己填一个新版本" })).toBeVisible();
});

test("版本多的时候上面有一排标签，点一下只看那个平台", async ({ page }) => {
  await openChooser(page);

  // 全部，加上 6 个平台
  const filters = page.getByRole("radiogroup", { name: "筛选版本" });
  await expect(filters.getByRole("radio")).toHaveCount(7);
  await filters.getByRole("radio", { name: "Switch" }).click();
  await expect(versionCards(page)).toHaveCount(2);
  await expect(version(page, "Switch · 日版")).toBeVisible();
  await expect(version(page, "Switch · 美版")).toBeVisible();
  await expect(version(page, "PS5 · 日版")).toHaveCount(0);

  await filters.getByRole("radio", { name: "全部" }).click();
  await expect(versionCards(page)).toHaveCount(12);
});

test("选中哪个版本，平台、地区和封面就都是那个版本的", async ({ page }) => {
  /** 选一个版本存下来，回到它的详情页。 */
  const save = async (text: string) => {
    await openChooser(page);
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

test("选好了还能换一个版本；用过的版本排在卡片最前面", async ({ page }) => {
  await openChooser(page);
  await version(page, "Switch · 日版").click();
  await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText("Switch · 日版");

  // 选错了可以换：回到卡片，换一个
  await page.getByRole("button", { name: "换一个版本" }).click();
  await expect(versionCards(page)).toHaveCount(12);
  await version(page, "PS5 · 美版").click();
  await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText("PS5 · 美版");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);

  // 再录两个：PS5 的日版和 Switch 的日版
  for (const text of ["PS5 · 日版", "Switch · 日版"]) {
    await openChooser(page);
    await version(page, text).click();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page).toHaveURL(ITEM_URL);
  }

  await openChooser(page);
  // 用过的卡片上有“已有 N 件”。规则是用过的全排在没用过的前面；它们之间怎么排，
  // 还要看这个空间里别的藏品收了些什么平台和地区（那部分规则有单元测试），所以这里不限定先后
  const used = await versionCards(page).evaluateAll((cards) =>
    cards.map((card) => card.textContent?.includes("已有") ?? false),
  );
  expect(used).toEqual([...used.filter(Boolean), ...used.filter((recorded) => !recorded)]);
  // 这一个用例里录了三个
  expect(used.filter(Boolean).length).toBeGreaterThanOrEqual(3);
  await expect(versionCards(page)).toHaveCount(12);
});

test("换了新的数据后刷新：变了资料或封面的更新，没变的原样不动", async ({ page }) => {
  // 先记下刷新前的样子
  await openChooser(page);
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

  await openChooser(page);
  // 换了图的日版重新下载了，地址变了；没变的两个原样不动
  expect(await thumbOf(page, "Switch · 日版")).not.toBe(japaneseBefore);
  expect(await thumbOf(page, "Switch · 美版")).toBe(americanBefore);
  expect(await thumbOf(page, "PS5 · 日版")).toBe(playstationBefore);
  // 新出现的游戏没有被导进来
  await expect(versionCards(page)).toHaveCount(12);

  // 改过的发行日期跟着更新了
  await version(page, "Switch · 美版").click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, "2016-06-16")).toBeVisible();
});

test("按名单导：一个作品在所有平台上的条目都要，没封面的不导，不在名单上的不要", async ({
  page,
}) => {
  if (!covers) throw new Error("封面的图片服务没有开起来");
  const tag = stamp.toString(36);
  const listed = `名单上的游戏 ${tag}`;
  const bare = `名单上没封面的游戏 ${tag}`;
  const unlisted = `名单外的游戏 ${tag}`;
  const cover = { region: "Japan", url: `${covers.base}/jp.png` };
  const output = await importFromJson(
    [
      {
        databaseId: `${stamp}81`,
        name: listed,
        platform: "Nintendo Switch",
        covers: [cover, { region: "North America", url: `${covers.base}/us.png` }],
      },
      // 同一个游戏在另一个平台上，没有封面
      { databaseId: `${stamp}82`, name: listed, platform: "Sony Playstation 4", covers: [] },
      { databaseId: `${stamp}83`, name: bare, platform: "Nintendo Switch", covers: [] },
      { databaseId: `${stamp}84`, name: unlisted, platform: "Nintendo Switch", covers: [cover] },
    ],
    ["--covered-only"],
    // 两头有空格、空行、注释和分组标题，都照样认；大小写也不必一模一样
    ["# 精选名单", "[甲]", `  ${listed.toUpperCase()}  `, "", "# 没封面", bare],
  );
  // 名单上的两个游戏一共 3 个条目，其中没封面的 2 个不导；名单外的那个不看
  expect(output).toContain("2 个条目没有封面，不导");
  expect(output).toMatch(/选了 1 个条目：1 个作品、2 个版本。/);
  expect(output).toMatch(/新导入 2 个版本，更新 0 个版本/);

  const listbox = () => page.getByRole("listbox", { name: "已经录过的作品" });
  await open(page, "/items/new?category=game");
  const title = page.getByLabel("标题");

  // 名单上的那个导进来了：Switch 的两个版本都在，没封面的 PS4 没有
  await title.fill(listed);
  const row = listbox().getByRole("option").filter({ hasText: "2 个版本" });
  await expect(row).toBeVisible();
  await row.click();
  await expect(versionCards(page)).toHaveCount(2);
  await expect(version(page, "Switch · 日版")).toBeVisible();
  await expect(version(page, "Switch · 美版")).toBeVisible();
  await expect(chooser(page).getByRole("button").filter({ hasText: "PS4" })).toHaveCount(0);

  // 名单上但没封面的、不在名单上的，都没导进来，联想里只剩“新建”
  for (const name of [bare, unlisted]) {
    await open(page, "/items/new?category=game");
    await title.fill(name);
    await expect(listbox().getByRole("option", { name: `新建《${name}》` })).toBeVisible();
    await expect(listbox().getByRole("option")).toHaveCount(1);
  }
});
