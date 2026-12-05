import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DATABASE_URL, E2E_DATA_DIR } from "../playwright.config";
import { solidPng } from "./images";
import { login, logout, open, openDetails, openForm, openSharedBox } from "./helpers";

// 封面的显示规矩：
// - 栏位是固定大小的：一行里的栏位都一样，形状按类别来定（书 7:10、唱片方、其余 3:4；混着几类的一行用 3:4）。
// - 图片在栏位里按比例缩放，贴着长边或者宽边尽量填满，不拉伸、不裁切。详情页的画框同理。
// - 东西不多时栏位撑大，东西多时退回最小高度、换行。
// - 交给浏览器的尺寸是如实的：srcset 写每一档的真实像素。

// 每次运行用一个不一样的名字，这样反复跑也不会和上次的数据混在一起。
const stamp = Date.now();
const run = stamp.toString(36);
const GAME = `封面测试游戏 ${run}`;
const BOOK = `封面测试书 ${run}`;
const MUSIC = `封面测试唱片 ${run}`;
const PHOTO_TITLE = `封面测试照片 ${run}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;

test.describe.configure({ mode: "serial" });

// 一个游戏在四个平台上，一个平台一个版本，每个版本的封面是一种形状。
// 键是平台在 LaunchBox 里的名字，值是它在表单和卡片上的叫法、封面的像素。
const SHAPES = {
  "Nintendo Switch": { label: "Switch", width: 352, height: 570 },
  "Microsoft Xbox One": { label: "Xbox One", width: 600, height: 600 },
  Windows: { label: "PC", width: 1600, height: 900 },
  "Sony Playstation 5": { label: "PS5", width: 200, height: 300 },
} as const;
type Shape = (typeof SHAPES)[keyof typeof SHAPES];
const GAME_LABELS = Object.values(SHAPES).map((entry) => entry.label);

// 和 src/lib/images/layout.ts 里的 SLOT 一致：栏位的宽高比（宽 ÷ 高）
const SLOT_BOOK = 0.7;
const SLOT_MUSIC = 1;
const SLOT_DEFAULT = 0.75;

/** 一张卡片上的栏位和它里面的图。 */
interface CoverMetrics {
  href: string;
  // 栏位的大小
  slotWidth: number;
  slotHeight: number;
  hasImage: boolean;
  loaded: boolean;
  naturalWidth: number;
  naturalHeight: number;
  // 图片能用的地方：栏位减去四周的留白
  innerWidth: number;
  innerHeight: number;
  objectFit: string;
  src: string;
  srcSet: string;
}

// 网格、陈列架、盒子和搜索结果里，一张卡片是列表项里的一个链接：第一层是栏位，栏位里的图是封面
const CARDS = "ul.cover-row > li > a";
const CARD_SCOPE = `main ${CARDS}`;
// 录入只能在盒子里进行。别的测试文件的东西都录在共用的“测试盒子”里（helpers.ts），这一页相当于以前的“未装盒”。
// 书和唱片另外有自己的盒子：一个盒子里都是同一类，栏位才是那个类别的形状
let bookBox = "";
let musicBox = "";
// 盒子页面的地址是 /boxes/编号，表单的网址上要的是编号
const boxIdOf = (boxPath: string) => boxPath.split("/").pop() ?? "";

// 所有测试共用一个数据库，别的测试文件也往里录东西。所以看列表时不看整个页面：
// 按这次运行独有的标题搜，搜索结果里就只有自己录的那几件
const search = (view: "" | "/shelf", query: string) => `${view}?q=${encodeURIComponent(query)}`;
const GAME_QUERY = search("", GAME);

/**
 * 量出一批卡片的栏位。scope 里每个链接是一张卡片：第一层是栏位，栏位里的图是封面。
 * 给了 hrefs 就只量这几件藏品的卡片。
 * 栏位的大小用 offsetWidth / offsetHeight：它们是排版出来的大小，不受陈列架那种透视变形的影响。
 */
async function measureCovers(page: Page, scope: string, hrefs?: string[]): Promise<CoverMetrics[]> {
  return page.evaluate(
    ({ selector, hrefs }) => {
      return [...document.querySelectorAll<HTMLAnchorElement>(selector)]
        .filter((card) => !hrefs || hrefs.includes(card.getAttribute("href") ?? ""))
        .map((card) => {
          const slot = card.firstElementChild as HTMLElement;
          const img = slot.querySelector("img");
          if (!img) {
            return {
              href: card.getAttribute("href") ?? "",
              slotWidth: slot.offsetWidth,
              slotHeight: slot.offsetHeight,
              hasImage: false,
              loaded: false,
              naturalWidth: 0,
              naturalHeight: 0,
              innerWidth: 0,
              innerHeight: 0,
              objectFit: "",
              src: "",
              srcSet: "",
            };
          }
          const image = img as HTMLImageElement;
          const style = getComputedStyle(image);
          return {
            href: card.getAttribute("href") ?? "",
            slotWidth: slot.offsetWidth,
            slotHeight: slot.offsetHeight,
            hasImage: true,
            loaded: image.complete && image.naturalWidth > 0,
            naturalWidth: image.naturalWidth,
            naturalHeight: image.naturalHeight,
            innerWidth:
              slot.offsetWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
            innerHeight:
              slot.offsetHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
            objectFit: style.objectFit,
            src: image.currentSrc,
            srcSet: image.srcset,
          };
        });
    },
    { selector: scope, hrefs },
  );
}

/** 等这些卡片上的封面都加载完。 */
async function coversLoaded(page: Page, scope: string) {
  await page.waitForFunction(
    (selector) =>
      [...document.querySelectorAll(`${selector} img`)].every(
        (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
      ),
    scope,
    { timeout: 15000 },
  );
}

const near = (actual: number, expected: number, tolerance = 0.02) =>
  Math.abs(actual - expected) <= Math.abs(expected) * tolerance;

/** 按比例放进一个框里之后画出来多大：贴着长边或者宽边，另一边不超出。 */
function fit(ratio: number, width: number, height: number) {
  const drawnWidth = Math.min(width, height * ratio);
  return { width: drawnWidth, height: drawnWidth / ratio };
}

/**
 * 图片在栏位里显示得完整、填得尽量满：
 * 图加载了，是整张放进去的（contain，不裁切），贴着长边或者宽边（有一边正好是栏位里能用的宽或高），另一边不超出去。
 * 图和栏位的形状差不多（相差不到 5%）时，空着的地方不该超过一成。
 */
function expectFilled(cover: CoverMetrics) {
  expect(cover.hasImage, `${cover.href} 没有封面`).toBe(true);
  expect(cover.loaded, `${cover.href} 的封面没有加载出来`).toBe(true);
  expect(cover.objectFit, `${cover.href} 的封面不是整张放进去的`).toBe("contain");
  const ratio = cover.naturalWidth / cover.naturalHeight;
  const drawn = fit(ratio, cover.innerWidth, cover.innerHeight);
  const label = `${cover.href}：图 ${cover.naturalWidth}x${cover.naturalHeight}，栏位里能用的 ${cover.innerWidth.toFixed(0)}x${cover.innerHeight.toFixed(0)}`;
  // 有一边正好贴着
  expect(
    near(drawn.width, cover.innerWidth, 0.01) || near(drawn.height, cover.innerHeight, 0.01),
    `${label}，没有贴着边`,
  ).toBe(true);
  // 另一边不超出去
  expect(drawn.width, label).toBeLessThanOrEqual(cover.innerWidth * 1.01);
  expect(drawn.height, label).toBeLessThanOrEqual(cover.innerHeight * 1.01);
  // 形状差不多的图要填得满
  const slotRatio = cover.slotWidth / cover.slotHeight;
  if (near(ratio, slotRatio, 0.05)) {
    const fill = (drawn.width * drawn.height) / (cover.innerWidth * cover.innerHeight);
    expect(fill, `${label}，空得太多`).toBeGreaterThanOrEqual(0.9);
  }
}

/** 这一行里的栏位都一样大；给了形状时，还是这个形状。 */
function expectUniformSlots(covers: CoverMetrics[], slotRatio?: number) {
  expect(covers.length).toBeGreaterThan(0);
  const widths = covers.map((cover) => cover.slotWidth);
  const heights = covers.map((cover) => cover.slotHeight);
  expect(Math.max(...widths) - Math.min(...widths), "栏位不一样宽").toBeLessThanOrEqual(1);
  expect(Math.max(...heights) - Math.min(...heights), "栏位不一样高").toBeLessThanOrEqual(1);
  if (slotRatio !== undefined) {
    for (const cover of covers) {
      expect(
        near(cover.slotWidth / cover.slotHeight, slotRatio),
        `${cover.href}：栏位的比例是 ${(cover.slotWidth / cover.slotHeight).toFixed(3)}，应该是 ${slotRatio}`,
      ).toBe(true);
    }
  }
}

/** 一个列表里排卡片的情况：几行、这一行有多宽、从第一张的左边到最后一张的右边有多宽。 */
function measureRow(page: Page, selector: string) {
  return page.locator(selector).evaluate((element) => {
    const list = element as HTMLElement;
    const items = [...list.children] as HTMLElement[];
    const first = items[0].getBoundingClientRect();
    const last = items[items.length - 1].getBoundingClientRect();
    return {
      width: list.clientWidth,
      used: last.right - first.left,
      rows: new Set(items.map((item) => item.offsetTop)).size,
    };
  });
}

/** 详情页的画框：有图时是一个点开能放大的按钮，没有图时是一块带首字的占位。 */
const frame = (page: Page) => page.locator('main [class*="aspect-(--slot)"]');
/** 详情页的主图：画框里的那一张。 */
const hero = (page: Page) => page.getByRole("button", { name: "放大查看" });

/** 量详情页的画框和里面的图。 */
async function frameMetrics(page: Page) {
  const element = frame(page).first();
  await expect(element).toBeVisible();
  return element.evaluate((node) => {
    const box = node as HTMLElement;
    const image = box.querySelector("img") as HTMLImageElement | null;
    const style = image ? getComputedStyle(image) : null;
    const frameWidth = box.offsetWidth;
    const frameHeight = box.offsetHeight;
    return {
      frameWidth,
      frameHeight,
      loaded: Boolean(image && image.complete && image.naturalWidth > 0),
      naturalWidth: image?.naturalWidth ?? 0,
      naturalHeight: image?.naturalHeight ?? 0,
      innerWidth: image
        ? frameWidth - parseFloat(style!.paddingLeft) - parseFloat(style!.paddingRight)
        : 0,
      innerHeight: image
        ? frameHeight - parseFloat(style!.paddingTop) - parseFloat(style!.paddingBottom)
        : 0,
      src: image?.currentSrc ?? "",
      objectFit: style?.objectFit ?? "",
    };
  });
}

/** 画框里的图贴着长边或者宽边填满，另一边不超出去。 */
function expectFillsFrame(image: Awaited<ReturnType<typeof frameMetrics>>, label: string) {
  expect(image.loaded, `${label}：主图没有加载出来`).toBe(true);
  expect(image.objectFit, `${label}：主图不是整张放进去的`).toBe("contain");
  const ratio = image.naturalWidth / image.naturalHeight;
  const drawn = fit(ratio, image.innerWidth, image.innerHeight);
  expect(
    near(drawn.width, image.innerWidth, 0.01) || near(drawn.height, image.innerHeight, 0.01),
    `${label}：主图没有贴着边`,
  ).toBe(true);
  expect(drawn.width, `${label}：主图超出了画框`).toBeLessThanOrEqual(image.innerWidth * 1.01);
  expect(drawn.height, `${label}：主图超出了画框`).toBeLessThanOrEqual(image.innerHeight * 1.01);
}

/** 画框的大小（固定值）：宽和高各自差不到 1%。 */
function expectFrameSize(
  image: Awaited<ReturnType<typeof frameMetrics>>,
  label: string,
  width: number,
  height: number,
) {
  expect(near(image.frameWidth, width, 0.01), `${label} 的画框宽度`).toBe(true);
  expect(near(image.frameHeight, height, 0.01), `${label} 的画框高度`).toBe(true);
}

/** 放大查看里实际画出来有多高：框里按比例放得下的最大的一张。 */
const drawnHeight = (boxWidth: number, boxHeight: number, ratio: number) =>
  Math.min(boxWidth / ratio, boxHeight);

/** 等放大查看打开，里面的图加载完，交回它的样子。 */
async function zoomedImage(page: Page) {
  const dialog = page.getByRole("dialog");
  const image = dialog.locator("img");
  await expect(image).toBeVisible();
  await page.waitForFunction(
    () => {
      const img = document.querySelector("[role='dialog'] img") as HTMLImageElement | null;
      return Boolean(img && img.complete && img.naturalWidth > 0);
    },
    undefined,
    { timeout: 15000 },
  );
  // 弹窗是放大着进场的（从 95% 到 100%），等它停稳了再量
  await dialog.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  return image.evaluate((element) => {
    const img = element as HTMLImageElement;
    const box = img.getBoundingClientRect();
    return {
      boxWidth: box.width,
      boxHeight: box.height,
      ratio: img.naturalWidth / img.naturalHeight,
      src: img.currentSrc,
      alt: img.alt,
      objectFit: getComputedStyle(img).objectFit,
    };
  });
}

/** srcset 里每一档的宽度描述，比如 ["320w", "600w"]。 */
const widthsOf = (srcSet: string) => srcSet.split(", ").map((part) => part.split(" ")[1]);

/**
 * 封面从本地的图片服务上拿，不访问外网。文件名就是“宽x高”，要多大给多大。
 */
async function startCoverServer() {
  const cache = new Map<string, Buffer>();
  const server: Server = createServer((request, response) => {
    const match = /(\d+)x(\d+)\.png$/.exec(request.url ?? "");
    if (!match) {
      response.writeHead(404).end();
      return;
    }
    let png = cache.get(match[0]);
    if (!png) {
      png = solidPng(Number(match[1]), Number(match[2]), [200, 60, 60]);
      cache.set(match[0], png);
    }
    response.writeHead(200, { "content-type": "image/png" });
    response.end(png);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** 走真实的导入脚本，连的是测试数据库，不碰开发数据。 */
async function importFromJson(rows: unknown[]) {
  // 必须异步等它：封面所在的图片服务跑在这个进程里，同步等待的话它就没法应答了。
  const dir = await mkdtemp(path.join(tmpdir(), "display-diary-covers-"));
  try {
    const file = path.join(dir, "games.json");
    await writeFile(file, JSON.stringify(rows));
    await promisify(execFile)(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/catalog-games.mts", "--file", file],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL, DATA_DIR: E2E_DATA_DIR },
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// 封面的地址前后要一致，所以这个图片服务开到全部测试结束才关
let covers: { base: string; close: () => Promise<void> } | undefined;
// 每件藏品的详情页地址，键是下面的 save… 函数记下的名字
const itemUrls = new Map<string, string>();

test.beforeAll(async () => {
  const server = await startCoverServer();
  covers = server;
  await importFromJson(
    Object.entries(SHAPES).map(([platform, { width, height }], index) => ({
      databaseId: `${stamp}${index}`,
      name: GAME,
      platform,
      releaseDate: "2015-05-19",
      ratingCount: 100 - index,
      covers: [{ region: "North America", url: `${server.base}/${width}x${height}.png` }],
    })),
  );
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

const saveButton = (page: Page) => page.getByRole("button", { name: "保存", exact: true });
const remember = (page: Page, key: string) =>
  itemUrls.set(key, page.url().replace(/^https?:\/\/[^/]+/, ""));

/** 从录入表单选一个版本存下来，回到它的详情页。 */
async function saveVersion(page: Page, shape: Shape) {
  await openForm(page, "category=game");
  await page.getByLabel("标题").fill(GAME);
  // 联想里这个游戏的那一行，上面写着它有几个版本（底下“新建”那一行也带着游戏名，所以按“个版本”认）
  await page.getByRole("option").filter({ hasText: `${GAME_LABELS.length} 个版本` }).click();
  await page
    .getByRole("group", { name: "版本" })
    .getByRole("button", { name: shape.label, exact: true })
    .click();
  await saveButton(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: GAME, exact: true })).toBeVisible();
  remember(page, shape.label);
}

/** 填标题，顺手把标题底下弹出来的联想列表收起来（它挡着下面的字段）。 */
async function fillTitle(page: Page, title: string) {
  await page.getByLabel("标题", { exact: true }).fill(title);
  await page.getByRole("heading", { name: "录入藏品" }).click();
}

/** 等表单里的照片都传完：保存按钮可以点了，缩略图换成了服务器上的地址。 */
async function waitForUploads(page: Page) {
  await expect(saveButton(page)).toBeEnabled({ timeout: 15000 });
  await expect(page.locator("ul li img").first()).toHaveAttribute("src", /^\/media\//, {
    timeout: 15000,
  });
}

/** 录一本书：自己填的，没有封面。 */
async function saveBook(page: Page, key: string, title: string) {
  await openForm(page, "category=book", boxIdOf(bookBox));
  await fillTitle(page, title);
  await openDetails(page);
  await page.getByLabel("作者").fill("某人");
  await saveButton(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  remember(page, key);
}

/** 录一件只有照片的、自由添加的藏品。files 是它的照片，第一张是主图。 */
async function savePhotoItem(
  page: Page,
  key: string,
  title: string,
  files: { name: string; width: number; height: number }[],
) {
  await openForm(page);
  await page.getByLabel("名称").fill(title);
  await page.locator("input[type=file]").setInputFiles(
    files.map((file) => ({
      name: file.name,
      mimeType: "image/png",
      buffer: solidPng(file.width, file.height, [60, 120, 200]),
    })),
  );
  await waitForUploads(page);
  await saveButton(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
  remember(page, key);
}

/** 新建一个盒子，返回这个盒子的地址：首页上多出来的一格是个链接。 */
async function createBox(page: Page, name: string): Promise<string> {
  await open(page, "/");
  await page.getByRole("button", { name: "新建盒子" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  await dialog.getByRole("button", { name: "新建" }).click();
  await expect(dialog).toBeHidden();
  const tile = page.getByRole("main").getByRole("link", { name: new RegExp(`^${name}，`) });
  await expect(tile).toBeVisible();
  const href = await tile.getAttribute("href");
  expect(href).toMatch(/^\/boxes\/[0-9a-f-]{36}$/);
  return href ?? "";
}

const shapeOf = (label: string): Shape => Object.values(SHAPES).find((entry) => entry.label === label)!;
const labelByUrl = (href: string) => [...itemUrls].find(([, url]) => url === href)![0];
// 一件藏品卡片上的封面
const cardOf = (key: string) => `${CARD_SCOPE}[href="${itemUrls.get(key)}"]`;
const isGame = (href: string) => GAME_LABELS.some((label) => itemUrls.get(label) === href);

test("四种形状的封面各录一件", async ({ page }) => {
  for (const shape of Object.values(SHAPES)) await saveVersion(page, shape);
});

test("网格里栏位一样大，图片贴着长边或者宽边填满", async ({ page }) => {
  // 电脑上（1280 宽）。搜索结果用的就是网格的排法
  await open(page, GAME_QUERY);
  await expect(page.locator(CARD_SCOPE)).toHaveCount(4);
  await coversLoaded(page, CARD_SCOPE);

  const measured = await measureCovers(page, CARD_SCOPE);
  // 四张都是游戏：栏位都是 3:4，一样大
  expectUniformSlots(measured, SLOT_DEFAULT);
  for (const cover of measured) {
    expectFilled(cover);
    // 取到的就是那个形状的图
    const shape = shapeOf(labelByUrl(cover.href));
    expect(
      near(cover.naturalWidth / cover.naturalHeight, shape.width / shape.height, 0.01),
      shape.label,
    ).toBe(true);
  }
  // 四张一行放得下，不用撑满，高度就是这一档的上限 300
  const row = await measureRow(page, "main ul.cover-row");
  expect(row.rows).toBe(1);
  expect(row.used).toBeLessThan(row.width);
  expect(measured[0].slotHeight).toBeGreaterThanOrEqual(299);
  expect(measured[0].slotHeight).toBeLessThanOrEqual(301);
});

test("东西不多时栏位撑大；手机上放不下就换行", async ({ page }) => {
  // 800 宽：四张正好撑满一行，高度落在最小和最大之间，两个极限都没碰到
  await page.setViewportSize({ width: 800, height: 900 });
  await open(page, GAME_QUERY);
  await coversLoaded(page, CARD_SCOPE);
  const measured = await measureCovers(page, CARD_SCOPE);
  expectUniformSlots(measured, SLOT_DEFAULT);
  for (const cover of measured) expectFilled(cover);

  // 这一档上高度的范围是 180 到 280。按这一行的宽度算出来是 230 多
  const heights = measured.map((cover) => cover.slotHeight);
  expect(Math.min(...heights)).toBeGreaterThan(182);
  expect(Math.max(...heights)).toBeLessThan(278);

  // 正好撑满这一行：都在同一行，从第一张的左边到最后一张的右边差不多是整行的宽度
  const row = await measureRow(page, "main ul.cover-row");
  expect(row.rows).toBe(1);
  expect(row.used).toBeGreaterThan(row.width * 0.97);
  expect(row.used).toBeLessThanOrEqual(row.width);

  // 手机上（390 宽）：高度退回最小的 148，一行放三张，第四张换行
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, GAME_QUERY);
  await coversLoaded(page, CARD_SCOPE);
  const phone = await measureCovers(page, CARD_SCOPE);
  expectUniformSlots(phone, SLOT_DEFAULT);
  for (const cover of phone) {
    expectFilled(cover);
    expect(cover.slotHeight).toBeGreaterThanOrEqual(147);
    expect(cover.slotHeight).toBeLessThanOrEqual(149);
  }
  const phoneRow = await measureRow(page, "main ul.cover-row");
  expect(phoneRow.rows).toBe(2);
});

test("再录三本书和一张带照片的唱片", async ({ page }) => {
  // 录入只能在盒子里进行：先给书和唱片各建一个盒子，直接录进去
  bookBox = await createBox(page, `封面测试·书 ${run}`);
  musicBox = await createBox(page, `封面测试·唱片 ${run}`);

  // 书：自己填的，没有封面。三本是给陈列架用的：手机上一行放三本
  await saveBook(page, "书一", `${BOOK} 一`);
  await saveBook(page, "书二", `${BOOK} 二`);
  await saveBook(page, "书三", `${BOOK} 三`);

  // 唱片：拍了一张方形的照片当封面
  await openForm(page, "category=music", boxIdOf(musicBox));
  await fillTitle(page, MUSIC);
  await openDetails(page);
  await page.getByLabel("艺术家").fill("某人");
  await page.getByLabel("媒体格式").selectOption("cd");
  await page.locator("input[type=file]").setInputFiles([
    { name: "square.png", mimeType: "image/png", buffer: solidPng(600, 600, [60, 120, 200]) },
  ]);
  await waitForUploads(page);
  await saveButton(page).click();
  await expect(page).toHaveURL(ITEM_URL);
  remember(page, "唱片");
});

test("栏位的形状按类别来定：书 7:10，唱片是方的，混着几类的一行用 3:4", async ({ page }) => {
  // 点开一个盒子，里面都是同一类（书、唱片是前面直接录进去的），栏位就是那个类别的形状
  await open(page, bookBox);
  // 这几本书没有封面：栏位照样在，是一块带首字的占位
  const books = await measureCovers(page, CARD_SCOPE);
  expect(books.length).toBeGreaterThanOrEqual(3);
  expectUniformSlots(books, SLOT_BOOK);
  for (const key of ["书一", "书二", "书三"]) {
    expect(books.find((cover) => cover.href === itemUrls.get(key))?.hasImage).toBe(false);
  }

  await open(page, musicBox);
  await coversLoaded(page, CARD_SCOPE);
  const music = await measureCovers(page, CARD_SCOPE);
  expect(music.length).toBeGreaterThanOrEqual(1);
  expectUniformSlots(music, SLOT_MUSIC);
  for (const cover of music) expectFilled(cover);
  // 方形的照片放在方的栏位里，是填满的
  const disc = music.find((cover) => cover.href === itemUrls.get("唱片"))!;
  const drawn = fit(disc.naturalWidth / disc.naturalHeight, disc.innerWidth, disc.innerHeight);
  expect(near(drawn.width, disc.innerWidth, 0.01)).toBe(true);
  expect(near(drawn.height, disc.innerHeight, 0.01)).toBe(true);

  // 游戏的栏位是 3:4。共用的“测试盒子”里是四件游戏和别的用例录的东西，谁也不占多数
  await openSharedBox(page);
  for (const label of GAME_LABELS) await coversLoaded(page, cardOf(label));
  const games = (await measureCovers(page, CARD_SCOPE)).filter((cover) => isGame(cover.href));
  expect(games).toHaveLength(4);
  expectUniformSlots(games, SLOT_DEFAULT);

  // 搜索结果里只有书时，栏位就是书的形状；只有一张唱片时是方的
  await open(page, search("", BOOK));
  await expect(page.locator(CARD_SCOPE)).toHaveCount(3);
  expectUniformSlots(await measureCovers(page, CARD_SCOPE), SLOT_BOOK);
  await open(page, search("", MUSIC));
  await expect(page.locator(CARD_SCOPE)).toHaveCount(1);
  expectUniformSlots(await measureCovers(page, CARD_SCOPE), SLOT_MUSIC);
});

test("陈列架上的栏位同样大小，封面照样填满，搁板不压住封面", async ({ page }) => {
  await open(page, search("/shelf", GAME));
  await expect(page.locator(CARD_SCOPE)).toHaveCount(4);
  await coversLoaded(page, CARD_SCOPE);
  const measured = await measureCovers(page, CARD_SCOPE);
  expectUniformSlots(measured, SLOT_DEFAULT);
  for (const cover of measured) expectFilled(cover);

  // 搁板紧贴在栏位的下面：不压住封面，也不留出看得见的缝
  const gaps = await page.locator(CARD_SCOPE).evaluateAll((elements) =>
    elements.map((card) => {
      const slot = card.firstElementChild!.getBoundingClientRect();
      const lip = card.querySelector(':scope > span[aria-hidden="true"]')!.getBoundingClientRect();
      return lip.top - slot.bottom;
    }),
  );
  for (const gap of gaps) {
    expect(gap, "搁板压住了封面").toBeGreaterThanOrEqual(-0.5);
    expect(gap, "搁板和封面之间有缝").toBeLessThan(2);
  }

  // 手机上（390 宽）陈列架的三本书还在同一行里，栏位是书的形状
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, search("/shelf", BOOK));
  await expect(page.locator(CARD_SCOPE)).toHaveCount(3);
  const books = await measureCovers(page, CARD_SCOPE);
  expectUniformSlots(books, SLOT_BOOK);
  expect((await measureRow(page, "main ul.cover-row")).rows).toBe(1);
  for (const cover of books) expect(cover.slotHeight).toBeGreaterThanOrEqual(119);
});

test("srcset 里写的是每一档的真实宽度", async ({ page }) => {
  await open(page, GAME_QUERY);
  await coversLoaded(page, CARD_SCOPE);
  const srcSetOf = async (key: string) => (await measureCovers(page, cardOf(key)))[0].srcSet;

  // 方形的 600x600：不是以前写死的 320w 和 1280w，中图就是 600
  expect(widthsOf(await srcSetOf("Xbox One"))).toEqual(["320w", "600w"]);
  // 窄长的 352x570：缩略图按最长的一边缩到 320，宽是 198；中图就是来源上的 352
  expect(widthsOf(await srcSetOf("Switch"))).toEqual(["198w", "352w"]);
  // 横版的 1600x900：中图缩到了 1280
  expect(widthsOf(await srcSetOf("PC"))).toEqual(["320w", "1280w"]);
  // 来源上只有 200x300：缩略图和中图一样大，只列一档
  expect(widthsOf(await srcSetOf("PS5"))).toEqual(["200w"]);

  // 最窄的那一档用缩略图的地址，留给不支持 srcset 的浏览器
  expect(await srcSetOf("PC")).toMatch(/^\/media\/[0-9a-f-]+\?size=thumb 320w, /);
  // sizes 是栏位的宽度：同一个区的栏位一样大，所以这几张（都是游戏）的 sizes 也一样
  const sizesOf = (key: string) => page.locator(cardOf(key)).locator("img").getAttribute("sizes");
  expect(await sizesOf("Switch")).toBe(await sizesOf("Xbox One"));
});

test("详情页的画框固定大小、形状按类别来定，图片贴着长边或者宽边填满", async ({ page }) => {
  // 电脑上（1280x720）：高度是 min(520, 屏高的七成) = 504，宽度按形状来
  const withImage: [string, number, number][] = [
    // 游戏 3:4
    ["Xbox One", 378, 504],
    ["Switch", 378, 504],
    ["PS5", 378, 504],
    ["PC", 378, 504],
    // 唱片是方的
    ["唱片", 504, 504],
  ];
  for (const [key, width, height] of withImage) {
    await open(page, itemUrls.get(key)!);
    const image = await frameMetrics(page);
    expectFrameSize(image, key, width, height);
    expectFillsFrame(image, key);
    // 取的是中图
    expect(image.src, key).toContain("size=medium");
  }
  // 来源上只有 200x300 的那一张也是贴着画框上下两边的：画框是固定的，小的图放大了放进去
  await open(page, itemUrls.get("PS5")!);
  const small = await frameMetrics(page);
  const drawnSmall = fit(small.naturalWidth / small.naturalHeight, small.innerWidth, small.innerHeight);
  expect(near(drawnSmall.height, small.innerHeight, 0.01)).toBe(true);

  // 书没有封面：画框照样是书的形状，里面是一块带首字的占位
  await open(page, itemUrls.get("书一")!);
  const book = await frameMetrics(page);
  expectFrameSize(book, "书", 352.8, 504);
  expect(book.loaded).toBe(false);

  // 手机上（390x844）：画框占满一栏的宽度（358），高度按形状来
  await page.setViewportSize({ width: 390, height: 844 });
  const phoneCases: [string, number, number][] = [
    ["Xbox One", 358, 477],
    ["书一", 358, 511],
    ["唱片", 358, 358],
  ];
  for (const [key, width, height] of phoneCases) {
    await open(page, itemUrls.get(key)!);
    expectFrameSize(await frameMetrics(page), key, width, height);
  }
  await open(page, itemUrls.get("Xbox One")!);
  expectFillsFrame(await frameMetrics(page), "手机上的 Xbox One");
});

test("放大查看真的放大了，取的是最好的那一档", async ({ page }) => {
  await open(page, itemUrls.get("Xbox One")!);
  const before = await frameMetrics(page);

  await hero(page).click();
  const zoomed = await zoomedImage(page);

  // 目录里的封面没有单独存原图，最好的就是中图
  expect(zoomed.src).toContain("size=medium");
  expect(zoomed.objectFit).toBe("contain");
  expect(zoomed.alt).toBe(`${GAME} 第 1 张`);
  // 框尽量放满这一屏：高到屏幕的八成八
  expect(zoomed.boxHeight).toBeGreaterThanOrEqual(720 * 0.88 - 1);
  // 画出来的图比页面上的主图大
  expect(drawnHeight(zoomed.boxWidth, zoomed.boxHeight, zoomed.ratio)).toBeGreaterThan(
    fit(before.naturalWidth / before.naturalHeight, before.innerWidth, before.innerHeight).height *
      1.1,
  );
});

test("自己拍的照片放在 3:4 的栏位里：横的贴着左右，竖的贴着上下", async ({ page }) => {
  // 一件横的照片（800x600），一件竖的（600x800）
  await savePhotoItem(page, "横", `${PHOTO_TITLE} 横`, [
    { name: "landscape.png", width: 800, height: 600 },
  ]);
  await savePhotoItem(page, "竖", `${PHOTO_TITLE} 竖`, [
    { name: "portrait.png", width: 600, height: 800 },
  ]);

  // 没选类别的用默认的 3:4。共用的“测试盒子”里混着游戏和照片，谁也不占多数
  await openSharedBox(page);
  await coversLoaded(page, cardOf("横"));
  await coversLoaded(page, cardOf("竖"));
  const landscape = (await measureCovers(page, cardOf("横")))[0];
  const portrait = (await measureCovers(page, cardOf("竖")))[0];
  for (const cover of [landscape, portrait]) {
    expectFilled(cover);
    expect(near(cover.slotWidth / cover.slotHeight, SLOT_DEFAULT, 0.02)).toBe(true);
  }
  // 横的照片贴着栏位里能用的左右两边，上下各空一点
  const drawnLandscape = fit(
    landscape.naturalWidth / landscape.naturalHeight,
    landscape.innerWidth,
    landscape.innerHeight,
  );
  expect(near(drawnLandscape.width, landscape.innerWidth, 0.01)).toBe(true);
  expect(drawnLandscape.height).toBeLessThan(landscape.innerHeight * 0.8);
  // 竖的照片（3:4）和栏位一个形状，只空出四周那一圈留白
  const drawnPortrait = fit(
    portrait.naturalWidth / portrait.naturalHeight,
    portrait.innerWidth,
    portrait.innerHeight,
  );
  const portraitFill =
    (drawnPortrait.width * drawnPortrait.height) /
    (portrait.innerWidth * portrait.innerHeight);
  expect(portraitFill).toBeGreaterThanOrEqual(0.9);

  // 自己上传的照片有原图：800x600 的中图和原图一样大，只列中图。600x800 的竖照片：缩略图 240 宽，中图 600
  expect(widthsOf(landscape.srcSet)).toEqual(["320w", "800w"]);
  expect(widthsOf(portrait.srcSet)).toEqual(["240w", "600w"]);

  // 详情页里横的照片也是放在 3:4 的画框里，贴着左右两边
  await open(page, itemUrls.get("横")!);
  const image = await frameMetrics(page);
  expectFrameSize(image, "横", 378, 504);
  expectFillsFrame(image, "横");
  const drawn = fit(image.naturalWidth / image.naturalHeight, image.innerWidth, image.innerHeight);
  expect(near(drawn.width, image.innerWidth, 0.01)).toBe(true);
});

test("多张照片的藏品：缩略图也显示整张，点哪张放大哪张", async ({ page }) => {
  const key = "两张";
  const title = `${PHOTO_TITLE} 两张`;
  await savePhotoItem(page, key, title, [
    { name: "a.png", width: 800, height: 600 },
    { name: "b.png", width: 600, height: 800 },
  ]);

  // 一排缩略图，是整张放进去的，没有裁成正方形
  const thumbs = page.getByRole("button", { name: /^第 \d+ 张$/ });
  await expect(thumbs).toHaveCount(2);
  for (const thumb of await thumbs.all()) {
    await expect(thumb.locator("img")).toHaveCSS("object-fit", "contain");
    // 缩略图的地方只有 64 点宽，告诉浏览器按这个宽度挑档
    await expect(thumb.locator("img")).toHaveAttribute("sizes", "64px");
  }

  // 点第二张：放大查看里是竖的那张（3:4），取的是原图
  await thumbs.nth(1).click();
  const second = await zoomedImage(page);
  expect(near(second.ratio, 3 / 4, 0.01)).toBe(true);
  expect(second.src).toContain("size=original");
  expect(second.alt).toBe(`${title} 第 2 张`);
  await page.keyboard.press("Escape");

  // 列表的卡片右上角标着照片的张数
  await openSharedBox(page);
  const card = page.locator(cardOf(key));
  await coversLoaded(page, cardOf(key));
  await expect(card.locator("span").filter({ hasText: /^2$/ })).toBeVisible();
});

test("整理的时候栏位和封面都不变", async ({ page }) => {
  // 在共用的“测试盒子”里整理。别的用例也往里录东西，所以只看这个文件录的、还在这个盒子里的那几件
  await openSharedBox(page);
  const present: string[] = [];
  for (const url of itemUrls.values()) {
    if ((await page.locator(`${CARD_SCOPE}[href="${url}"]`).count()) > 0) present.push(url);
  }
  expect(present.length).toBeGreaterThanOrEqual(2);
  for (const url of present) await coversLoaded(page, `${CARD_SCOPE}[href="${url}"]`);
  const before = await measureCovers(page, CARD_SCOPE, present);
  expect(before).toHaveLength(present.length);

  await page.getByRole("button", { name: "整理" }).click();
  // 整理时每张卡片下面多了一行“移到…”，栏位还是那么大，封面还是完整的
  const shellOf = (url: string) =>
    page.locator("main ul.cover-row > li").filter({ has: page.locator(`a[href="${url}"]`) });
  for (const url of present) {
    await expect(shellOf(url).getByRole("combobox", { name: "移到…" })).toBeVisible();
    await coversLoaded(page, `${CARD_SCOPE}[href="${url}"]`);
  }
  const arranged = await measureCovers(page, CARD_SCOPE, present);
  expect(arranged).toHaveLength(present.length);
  const sizeOf = (cover: CoverMetrics) => `${cover.href} ${cover.slotWidth}x${cover.slotHeight}`;
  expect(arranged.map(sizeOf).sort()).toEqual(before.map(sizeOf).sort());
  for (const cover of arranged) if (cover.hasImage) expectFilled(cover);

  await page.getByRole("button", { name: "完成整理" }).click();
  await expect(page.getByRole("button", { name: "整理" })).toBeVisible();
});
