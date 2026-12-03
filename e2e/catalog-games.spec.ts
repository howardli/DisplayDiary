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

// 同一个游戏在 10 个平台上，一个平台一个版本。
// 超过 8 个，所以选版本的地方会出一排筛选标签。
const PLATFORMS = [
  ["Nintendo Switch", "Switch"],
  ["Sony Playstation 5", "PS5"],
  ["Sony Playstation 4", "PS4"],
  ["Sony Playstation 3", "PS3"],
  ["Microsoft Xbox One", "Xbox One"],
  ["Microsoft Xbox 360", "Xbox 360"],
  ["Windows", "PC"],
  ["Nintendo 3DS", "3DS"],
  ["Nintendo Wii U", "Wii U"],
  ["Sega Dreamcast", "Dreamcast"],
] as const;
const VERSIONS = PLATFORMS.length;

/**
 * 一份 LaunchBox 数据：上面的那些条目。每个条目有日版、美版两张封面，
 * 导入时一个平台只算一个版本；封面按地区的先后挑，先后跟着平台走（见 src/lib/catalog/launchbox.ts）：
 * 任天堂的机器和 Dreamcast 上用日版那张，别的平台上用美版那张。换了新的数据时在此基础上改。
 */
function games(base: string) {
  return PLATFORMS.map(([platform], index) => ({
    databaseId: `${stamp}${index}`,
    name: GAME,
    platform,
    releaseDate: "2015-05-19",
    developer: DEVELOPER,
    publisher: "测试发行商",
    ratingCount: 100 - index * 10,
    covers: [
      { region: "Japan", url: `${base}/${index}-jp.png` },
      { region: "North America", url: `${base}/${index}-us.png` },
    ],
  }));
}

// 详情页里某一条信息的“内容”部分
const fact = (page: Page, value: string) =>
  page.locator("dl dd").filter({ hasText: new RegExp(`^${value}$`) });

/** 联想里这个游戏的那一行。一个作品只占一行，上面写着它有几个版本。（底下“新建”那一行也带着游戏名，所以按“个版本”认） */
const workRow = (page: Page) =>
  page.getByRole("option").filter({ hasText: `${VERSIONS} 个版本` });

/** 标题框底下的联想列表，一个作品一行，最底下是“新建”。 */
const listbox = (page: Page) =>
  page.getByRole("listbox", { name: "已经录过的作品" });

/** 进了表单之后“你手里的是哪一个？”那一片。 */
const chooser = (page: Page) => page.getByRole("group", { name: "版本" });

/** 其中的一个版本，比如“Switch”。 */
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
  await expect(workRow(page)).toContainText(`${VERSIONS} 个版本`);
  await workRow(page).click();
  await expect(chooser(page)).toBeVisible();
}

/**
 * 封面从本地的图片服务上拿，不访问外网。日版是红的，美版是蓝的，换了图的（文件名以 -jp2 结尾）是绿的。
 */
async function startCoverServer() {
  const server: Server = createServer((request, response) => {
    const file = request.url ?? "";
    const color: Rgb = file.endsWith("-us.png")
      ? [60, 60, 200]
      : file.endsWith("-jp2.png")
        ? [60, 200, 60]
        : [200, 60, 60];
    response.writeHead(200, { "content-type": "image/png" });
    response.end(solidPng(600, 900, color));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/**
 * 走真实的导入脚本，连的是测试数据库，不碰开发数据。交回它打印的话。
 * names 是按名单导时用的名单，一行一个；aliases 是别名清单，每行“英文名 = 中文名, 简称”。
 */
async function importFromJson(
  rows: unknown[],
  flags: string[] = [],
  names?: string[],
  aliases?: string[],
) {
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
    const aliasFlags: string[] = [];
    if (aliases) {
      const list = path.join(dir, "aliases.txt");
      await writeFile(list, aliases.join("\n"));
      aliasFlags.push("--aliases", list);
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
        ...aliasFlags,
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

test("联想里一个作品只占一行；每个平台的版本在表单里各是一张卡片，各有各的封面", async ({
  page,
}) => {
  await open(page, "/items/new?category=game");
  await page.getByLabel("标题").fill(GAME);

  // 联想里只有这个游戏的一行和底下的“新建”，不再一个版本一行（表单里的下拉框也有 option，所以只数联想列表）
  await expect(workRow(page)).toContainText(`${VERSIONS} 个版本`);
  await expect(listbox(page).getByRole("option")).toHaveCount(2);
  await workRow(page).click();

  // 每个平台都是卡片，排在最后的 Dreamcast 也在；卡片上只有平台，不分地区
  await expect(versionCards(page)).toHaveCount(VERSIONS);
  for (const [, label] of PLATFORMS) {
    await expect(version(page, label)).toBeVisible();
  }

  // 各个平台的封面不是同一张
  const handheld = await thumbOf(page, "Switch");
  const playstation = await thumbOf(page, "PS5");
  expect(handheld).toMatch(/^\/media\//);
  expect(playstation).toMatch(/^\/media\//);
  expect(handheld).not.toBe(playstation);

  // 挑好之前不能保存；也可以不挑，自己填一个新版本
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeDisabled();
  await expect(chooser(page).getByRole("button", { name: "自己填一个新版本" })).toBeVisible();
});

test("版本多的时候上面有一排标签，点一下只看那个平台", async ({ page }) => {
  await openChooser(page);

  // 全部，加上每个平台一个
  const filters = page.getByRole("radiogroup", { name: "筛选版本" });
  await expect(filters.getByRole("radio")).toHaveCount(VERSIONS + 1);
  await filters.getByRole("radio", { name: "Switch" }).click();
  await expect(versionCards(page)).toHaveCount(1);
  await expect(version(page, "Switch")).toBeVisible();
  await expect(version(page, "PS5")).toHaveCount(0);

  await filters.getByRole("radio", { name: "全部" }).click();
  await expect(versionCards(page)).toHaveCount(VERSIONS);
});

test("选中哪个版本，平台和封面就都是那个版本的", async ({ page }) => {
  /** 选一个版本存下来，回到它的详情页。 */
  const save = async (text: string) => {
    await openChooser(page);
    await version(page, text).click();
    await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText(text);
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page).toHaveURL(ITEM_URL);
    await expect(page.getByRole("heading", { level: 1, name: GAME, exact: true })).toBeVisible();
  };

  await save("Switch");
  // 开发商、平台、发行日期和形态都是目录里的，不用自己填；目录里的版本不分地区
  await expect(fact(page, DEVELOPER)).toBeVisible();
  await expect(fact(page, "Switch")).toBeVisible();
  await expect(fact(page, "2015-05-19")).toBeVisible();
  await expect(fact(page, "实体")).toBeVisible();
  await expect(coverSrc(page)).toHaveAttribute("src", /^\/media\//);
  const handheldCover = await coverSrc(page).getAttribute("src");

  // 换一个平台，是另一个版本，封面也不一样
  await save("Xbox One");
  await expect(fact(page, "Xbox One")).toBeVisible();
  await expect(fact(page, "Switch")).toHaveCount(0);
  await expect(coverSrc(page)).toHaveAttribute("src", /^\/media\//);
  expect(await coverSrc(page).getAttribute("src")).not.toBe(handheldCover);
});

test("选好了还能换一个版本；用过的版本排在卡片最前面", async ({ page }) => {
  await openChooser(page);
  await version(page, "Switch").click();
  await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText("Switch");

  // 选错了可以换：回到卡片，换一个
  await page.getByRole("button", { name: "换一个版本" }).click();
  await expect(versionCards(page)).toHaveCount(VERSIONS);
  await version(page, "PS5").click();
  await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText("PS5");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);

  // 再录两个：Xbox One 的和 Switch 的
  for (const text of ["Xbox One", "Switch"]) {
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
  await expect(versionCards(page)).toHaveCount(VERSIONS);
});

test("换了新的数据后刷新：变了资料或封面的更新，没变的原样不动", async ({ page }) => {
  // 先记下刷新前的样子
  await openChooser(page);
  const handheldBefore = await thumbOf(page, "Switch");
  const playstationBefore = await thumbOf(page, "PS5");

  // 新的一份数据：Switch 上换了封面的图、改了发行日期，别的条目都没变。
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
          { region: "Japan", url: `${covers.base}/0-jp2.png` },
          { region: "North America", url: `${covers.base}/0-us.png` },
        ],
      },
      ...rest,
      {
        databaseId: `${stamp}99`,
        name: `刷新时新出现的游戏 ${stamp.toString(36)}`,
        platform: "Nintendo Switch",
        covers: [{ region: "Japan", url: `${covers.base}/99-jp.png` }],
      },
    ],
    ["--refresh"],
  );
  // 变了的只有 Switch 的那一个版本，其余的没动；新出现的那个游戏不导
  expect(output).toMatch(
    new RegExp(`新导入 0 个版本，更新 1 个版本，${VERSIONS - 1} 个版本没有变化`),
  );
  // 重新下载的只有换了图的那一张
  expect(output.match(/换上了新的封面/g)).toHaveLength(1);

  await openChooser(page);
  // 换了图的重新下载了，地址变了；没变的那个原样不动
  expect(await thumbOf(page, "Switch")).not.toBe(handheldBefore);
  expect(await thumbOf(page, "PS5")).toBe(playstationBefore);
  // 新出现的游戏没有被导进来
  await expect(versionCards(page)).toHaveCount(VERSIONS);

  // 改过的发行日期跟着更新了
  await version(page, "Switch").click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(fact(page, "2016-06-16")).toBeVisible();
});

test("预演：先报比对的结果，库里一点不动；只变了评分的不算变了", async ({ page }) => {
  if (!covers) throw new Error("封面的图片服务没有开起来");
  // 先记下现在的样子：Switch 的封面，和存一件之后详情页上的发行日期
  await openChooser(page);
  const handheldBefore = await thumbOf(page, "Switch");
  await version(page, "Switch").click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  const releaseDate = page.locator("dl dd").filter({ hasText: /^\d{4}-\d{2}-\d{2}$/ });
  const dateBefore = await releaseDate.innerText();

  // 新的一份数据：Switch 上改了发行日期、换了封面的图，各个条目的评分数都多了一个，还多了一个新游戏
  const [switchVersion, ...rest] = games(covers.base);
  if (!switchVersion) throw new Error("测试数据里没有 Switch 的条目");
  const newcomer = `预演时新出现的游戏 ${stamp.toString(36)}`;
  const output = await importFromJson(
    [
      {
        ...switchVersion,
        ratingCount: switchVersion.ratingCount + 1,
        releaseDate: "2017-03-03",
        covers: [
          { region: "Japan", url: `${covers.base}/0-jp3.png` },
          { region: "North America", url: `${covers.base}/0-us.png` },
        ],
      },
      ...rest.map((row) => ({ ...row, ratingCount: row.ratingCount + 1 })),
      {
        databaseId: `${stamp}98`,
        name: newcomer,
        platform: "Nintendo Switch",
        covers: [{ region: "Japan", url: `${covers.base}/98-jp.png` }],
      },
    ],
    ["--refresh", "--dry-run"],
  );
  // 资料变了的只有 Switch 那一个版本，换封面也算在它身上；评分变了的不算，只报一句。
  // 排头的版本就是 Switch，所以作品自己的发行日期也跟着变了，一并报出来
  expect(output).toContain("预演，什么都不写");
  expect(output).toMatch(
    new RegExp(
      `新导入 0 个版本，资料变了 1 个，封面要补或要换 0 个，${VERSIONS - 1} 个没变；只有热度变了的作品 1 个`,
    ),
  );
  expect(output).toContain(
    "· Switch：作品：raw.releaseDate、版本：attributes.releaseDate、版本：raw.releaseDate",
  );
  expect(output).not.toMatch(/已导入|换上了新的封面|补上了封面|更新 \d+ 个版本/);

  // 库里一点没动：封面还是原来那张，发行日期还是旧的，新游戏也没有导进来
  await openChooser(page);
  expect(await thumbOf(page, "Switch")).toBe(handheldBefore);
  await version(page, "Switch").click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(releaseDate).toHaveText(dateBefore);
  await open(page, "/items/new?category=game");
  await page.getByLabel("标题").fill(newcomer);
  await expect(listbox(page).getByRole("option")).toHaveCount(1);
});

test("按名单导：一个作品在所有平台上的条目都要，没封面的不导，不在名单上的不要", async ({
  page,
}) => {
  if (!covers) throw new Error("封面的图片服务没有开起来");
  const tag = stamp.toString(36);
  const listed = `名单上的游戏 ${tag}`;
  const bare = `名单上没封面的游戏 ${tag}`;
  const unlisted = `名单外的游戏 ${tag}`;
  const output = await importFromJson(
    [
      {
        databaseId: `${stamp}81`,
        name: listed,
        platform: "Nintendo Switch",
        covers: [
          { region: "Japan", url: `${covers.base}/81-jp.png` },
          { region: "North America", url: `${covers.base}/81-us.png` },
        ],
      },
      // 同一个游戏在另一个平台上，没有封面
      { databaseId: `${stamp}82`, name: listed, platform: "Sony Playstation 4", covers: [] },
      { databaseId: `${stamp}83`, name: bare, platform: "Nintendo Switch", covers: [] },
      {
        databaseId: `${stamp}84`,
        name: unlisted,
        platform: "Nintendo Switch",
        covers: [{ region: "Japan", url: `${covers.base}/84-jp.png` }],
      },
    ],
    ["--covered-only"],
    // 两头有空格、空行、注释和分组标题，都照样认；大小写也不必一模一样
    ["# 精选名单", "[甲]", `  ${listed.toUpperCase()}  `, "", "# 没封面", bare],
  );
  // 名单上的两个游戏一共 3 个条目，其中没封面的 2 个不导；名单外的那个不看
  expect(output).toContain("2 个条目没有封面，不导");
  expect(output).toMatch(/选了 1 个条目：1 个作品、1 个版本。/);
  expect(output).toMatch(/新导入 1 个版本，更新 0 个版本/);

  const title = page.getByLabel("标题");

  // 名单上的那个导进来了：只有 Switch 这一个版本，没封面的 PS4 没有。
  // 只有一个版本的作品，联想里那一行就是它，点一下直接选中
  await open(page, "/items/new?category=game");
  await title.fill(listed);
  const row = listbox(page).getByRole("option", { name: new RegExp(`^${listed} `) });
  await expect(row).toContainText("Switch");
  await expect(row).not.toContainText("PS4");
  await row.click();
  const picked = page.getByText("用的是已经录过的版本").locator("..");
  await expect(picked).toContainText("Switch");
  await expect(picked).not.toContainText("PS4");

  // 名单上但没封面的、不在名单上的，都没导进来，联想里只剩“新建”
  for (const name of [bare, unlisted]) {
    await open(page, "/items/new?category=game");
    await title.fill(name);
    await expect(listbox(page).getByRole("option", { name: `新建《${name}》` })).toBeVisible();
    await expect(listbox(page).getByRole("option")).toHaveCount(1);
  }
});

test("别名：中文名、简称都能搜到同一个作品，写在标题下面；改了清单再刷新就更新", async ({
  page,
}) => {
  if (!covers) throw new Error("封面的图片服务没有开起来");
  const tag = stamp.toString(36);
  const title = `别名测试游戏 ${tag}`;
  const zh = `别名中文 ${tag}`;
  const short = `AB${tag}`;
  const rows = [
    {
      databaseId: `${stamp}91`,
      name: title,
      platform: "Nintendo Switch",
      covers: [{ region: "Japan", url: `${covers.base}/91-jp.png` }],
    },
    {
      databaseId: `${stamp}92`,
      name: title,
      platform: "Sony Playstation 5",
      covers: [{ region: "Japan", url: `${covers.base}/92-jp.png` }],
    },
  ];
  const output = await importFromJson(
    rows,
    [],
    undefined,
    // 清单里的大小写不必和库里的一样；对不上任何作品的名字会列出来
    ["# 别名", `${title.toUpperCase()} = ${zh}, ${short}`, `数据里没有的游戏 ${tag} = 随便`],
  );
  expect(output).toContain("其中 1 个作品有别名");
  expect(output).toContain("别名清单里有 1 个作品名在数据里没找到");
  expect(output).toMatch(/新导入 2 个版本/);

  // 这个游戏在联想里占的那一行：一个作品一行，上面写着它有 2 个版本
  const row = () => listbox(page).getByRole("option").filter({ hasText: "2 个版本" });

  // 输中文名、输简称（不分大小写）、输英文原名，找到的都是同一个作品，行里写着中文名和简称
  for (const keyword of [zh, short.toLowerCase(), title]) {
    await open(page, "/items/new?category=game");
    await page.getByLabel("标题").fill(keyword);
    await expect(listbox(page).getByRole("option")).toHaveCount(2);
    await expect(row()).toContainText(title);
    await expect(row()).toContainText(`${zh} / ${short}`);
  }

  // 表单里作品卡的标题下面也写着
  await row().click();
  await version(page, "Switch").click();
  await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText("Switch");
  await expect(page.getByText(`${zh} / ${short}`, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  // 详情页的标题下面
  await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
  await expect(page.getByText(`${zh} / ${short}`, { exact: true })).toBeVisible();

  // 书架上按简称、按中文名都找得到这件藏品，卡片上写着中文名
  for (const keyword of [short.toLowerCase(), zh]) {
    await open(page, `/?q=${encodeURIComponent(keyword)}`);
    const card = page.getByRole("link", { name: title, exact: true });
    await expect(card).toContainText(`${zh} / ${short}`);
  }

  // 改了清单再刷新：别名跟着换掉。变了的是作品，只在它的第一个版本上报一声“更新”
  const refreshed = await importFromJson(
    rows,
    ["--refresh"],
    undefined,
    [`${title} = ${zh}改`],
  );
  expect(refreshed).toMatch(/新导入 0 个版本，更新 1 个版本/);
  await open(page, "/items/new?category=game");
  await page.getByLabel("标题").fill(zh);
  await expect(row()).toContainText(`${zh}改`);
  await open(page, `/?q=${encodeURIComponent(zh)}`);
  await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
});

test("来源改了条目的名字：版本挪到该在的作品下，藏品跟着走，腾空的作品删掉", async ({ page }) => {
  if (!covers) throw new Error("封面的图片服务没有开起来");
  const tag = stamp.toString(36);
  const title = `改名测试游戏 ${tag}`;
  const remake = `${title}：重制版`;
  const base = covers.base;
  const game = (index: number, platform: string, releaseDate: string) => ({
    databaseId: `${stamp}9${index}`,
    name: title,
    platform,
    releaseDate,
    covers: [{ region: "North America", url: `${base}/rename-${index}-us.png` }],
  });
  const [pc, handheld, playstation] = [
    game(1, "Windows", "2015-05-19"),
    game(2, "Nintendo Switch", "2016-06-16"),
    game(3, "Sony Playstation 5", "2017-03-03"),
  ];
  const titleInput = page.getByLabel("标题");
  // 联想里这个作品的那一行（底下“新建”那一行也带着游戏名，所以要求名字后面跟着空格）
  const work = (name: string) => listbox(page).getByRole("option", { name: new RegExp(`^${name} `) });

  // 三个平台上的版本先都在同一个作品下，PS5 上录了一件
  await importFromJson([pc, handheld, playstation], [
    "--platform",
    "Windows,Nintendo Switch,Sony Playstation 5",
  ]);
  await open(page, "/items/new?category=game");
  await titleInput.fill(title);
  await expect(work(title)).toContainText("3 个版本");
  await work(title).click();
  await version(page, "PS5").click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);

  // 来源把 PS5 上的那一版拆出去，单成一个游戏：版本挪到新名字的作品下。
  // 原来的作品名下少了它，作品资料在排头的版本上改；挪过去的那个版本自己记的名字也变了
  const split = await importFromJson([pc, handheld, { ...playstation, name: remake }], ["--refresh"]);
  expect(split.match(/挪到了另一个作品下：《[^》]* · PS5》/g)).toHaveLength(1);
  expect(split).toMatch(/更新 2 个版本，1 个版本没有变化/);
  await open(page, "/items/new?category=game");
  await titleInput.fill(title);
  await expect(work(title)).toContainText("2 个版本");
  await titleInput.fill(remake);
  // 只有一个版本的作品，那一行直接写着平台和藏品的件数：录的那一件跟着版本过来了
  await expect(work(remake)).toContainText("PS5");
  await expect(work(remake)).toContainText("1 个藏品");
  // 藏品指着的是版本，跟着走：在新名字的作品里选中的就是录过的那一个
  await work(remake).click();
  await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText("PS5");

  // 又改了回去：两组并成一组，版本挪回来，新名字那个作品腾空了，删掉
  const merged = await importFromJson([pc, handheld, playstation], ["--refresh"]);
  expect(merged.match(/挪到了另一个作品下：《[^》]* · PS5》/g)).toHaveLength(1);
  expect(merged).toContain("删掉 1 个一个版本都不剩的作品。");
  await open(page, "/items/new?category=game");
  await titleInput.fill(title);
  await expect(work(title)).toContainText("3 个版本");
  // 同一个游戏不再有两个作品：联想里只有它和底下的“新建”
  await expect(listbox(page).getByRole("option")).toHaveCount(2);
  // 录过的那一件还在 PS5 这个版本上
  await work(title).click();
  await version(page, "PS5").click();
  await expect(page.getByText("用的是已经录过的版本").locator("..")).toContainText("PS5");
});
