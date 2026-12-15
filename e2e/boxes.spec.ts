import postgres from "postgres";
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "./test";
import { E2E_DATABASE_URL } from "../playwright.config";
import {
  createBox,
  escapeRegExp,
  expectSignedIn,
  forgetSharedBox,
  open,
  openDetails,
  openForm,
  pickDate,
  runTag,
} from "./helpers";
import { wipeTestSpace } from "./wipe-test-space";
import { catalogAlbum, catalogGame, importCatalog, pickFromCatalog } from "./fixtures";

// 每次运行用不一样的名字，反复跑也不会互相干扰。
const run = runTag();
const BOX = `唱片 ${run}`;
const BOX_RENAMED = `黑胶 ${run}`;
const BOX2 = `游戏 ${run}`;
const ALBUM = (n: number) => `专辑 ${n} ${run}`;
const GAME = (n: number) => `游戏 ${n} ${run}`;
const SORTED_BOX = `排序 ${run}`;
const ITEM_URL = /\/items\/[0-9a-f-]{36}$/;
const BOX_URL = /^\/boxes\/[0-9a-f-]{36}$/;

// 拖动的时候要同时看见起点和终点，所以把窗口开得高一些。
const VIEWPORT = { width: 1280, height: 1500 };
test.use({ viewport: VIEWPORT });

test.describe.configure({ mode: "serial" });

// ---------- 找东西 ----------

// 首页或父盒里的一格盒子是个链接，读出来是“盒子名，几件 / 几个子盒 / 几盒 · 几件”（空盒子是“还是空的”）
const tileName = (name: string) => new RegExp(`^${escapeRegExp(name)}，`);
const anyTile = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("link", { name: /，(\d+ 件|\d+ 个子盒|\d+ 盒 · \d+ 件|还是空的)$/ });
const tile = (page: Page, name: string) =>
  page.getByRole("main").getByRole("link", { name: tileName(name) });
// 整理时盒子卡片外面是一个列表项，管理的按钮都在里面
const tileItem = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name: tileName(name) }) });

// 首页上盒子卡片的地址
async function boxPath(page: Page, name: string): Promise<string> {
  await open(page, "/");
  const href = await tile(page, name).getAttribute("href");
  expect(href).toMatch(/^\/boxes\/[0-9a-f-]{36}$/);
  return href ?? "";
}

// 打开一个盒子
async function openBox(page: Page, name: string): Promise<string> {
  const path = await boxPath(page, name);
  await open(page, path);
  return path;
}

// 一个盒子里卡片从左到右、从上到下的标题
const titlesIn = (page: Page) =>
  page
    .locator("main ul.cover-row > li a[aria-label]")
    .evaluateAll((links) => links.map((link) => link.getAttribute("aria-label")));

// 只留这次运行创建的藏品（标题都以 run 结尾）。别的测试会往同一个盒子里留东西
const own = (titles: (string | null)[]) =>
  titles.filter((title): title is string => Boolean(title && title.endsWith(run)));

// 整理时每张卡片是一个列表项，里面只有一个链接，就是卡片本身。
const cardOf = (page: Page, title: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });

// 整理时整张卡片（首页的一格盒子）就是拖着排顺序的把手：按住它就能拖，不用去找别的小图标。
// 拖动库给这一层标了 aria-roledescription="sortable"。平时没有；未装盒没有自己的顺序，也没有
const sortableIn = (item: Locator) => item.locator('[aria-roledescription="sortable"]');
const sortables = (page: Page) => page.locator('main [aria-roledescription="sortable"]');

// 首页上盒子的先后（读出来的名字，按先后）
const tileOrder = (page: Page) =>
  anyTile(page)
    .evaluateAll((links) => links.map((link) => link.getAttribute("aria-label") ?? ""))
    .then((labels) => labels.map((label) => label.split("，")[0]));
const isBefore = async (page: Page, first: string, second: string) => {
  const order = await tileOrder(page);
  return order.indexOf(first) < order.indexOf(second);
};

// 在“排序”下拉框里选一种，等服务器存完再回来。存是服务器操作（一次 POST）；
// 清单跟着变的时候可以等它变，不跟着变的时候（两种排法排出来正好一样）只能等这一次 POST：不等它存完就刷新，读到的可能还是旧的
const chooseSort = (select: Locator, value: string) =>
  Promise.all([
    select.page().waitForResponse((response) => response.request().method() === "POST"),
    select.selectOption(value),
  ]);

// 这个文件要从“一件藏品、一个盒子都没有”开始：把前面几个文件留下的东西清掉，后面的人什么都得重新建。
// 结束后再清一次，不留垃圾
const reset = async () => {
  await wipeTestSpace();
  forgetSharedBox();
};
// 用例要的专辑和游戏先进公共目录：走真实的导入脚本，不带封面，不访问外网。
// 这几件都从目录里选，所以先进公共目录
test.beforeAll(async () => {
  const stamp = Date.now();
  await importCatalog(
    "music",
    [ALBUM(1), ALBUM(2), `活着 ${run}`, `三体 ${run}`, `红楼梦 ${run}`, `Zelda ${run}`].map((title, index) =>
      catalogAlbum(`${stamp}${index}`, title, `歌手 ${index} ${run}`),
    ),
  );
  await importCatalog(
    "games",
    [GAME(1), GAME(2), GAME(3)].map((title, index) =>
      catalogGame(`${stamp}${index}`, title, "Nintendo Switch"),
    ),
  );
  await reset();
});
test.afterAll(reset);

// 在 box 这个盒子里直接录一件。录入只能在盒子里进行，所以表单的网址上带着盒子
async function addItem(
  page: Page,
  {
    category,
    title,
    box,
    acquired,
  }: { category: "游戏" | "唱片"; title: string; box: string; acquired?: string },
) {
  const path = await boxPath(page, box);
  await openForm(page, "", boxIdOf(path));
  await page.getByRole("radio", { name: category }).click();
  // 从目录里选：点联想里它那一行，资料都是目录里的
  await pickFromCatalog(page, title);
  // 入手日期收在“更多信息”里，是从面板上选的
  if (acquired) {
    await openDetails(page);
    await pickDate(page, "入手日期", acquired);
  }
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
}

// 盒子页面的地址是 /boxes/编号，表单的网址上要的是编号
const boxIdOf = (boxPath: string) => boxPath.split("/").pop() ?? "";

/**
 * 把一件藏品变成“以前没装盒的旧藏品”。应用里已经没有不放进盒子的路了，所以只能直接改数据库。
 * 表里 area_id 还允许为空，就是为这些旧数据留的。
 */
async function unbox(title: string) {
  const sql = postgres(E2E_DATABASE_URL, { max: 1 });
  try {
    await sql`update items set area_id = null where title = ${title}`;
  } finally {
    await sql.end({ timeout: 2 });
  }
}

// 拖起来之后，原来位置上的那一项会变淡。按这个等拖动真正开始。
// filter 里要从列表项里面找，不能带上 main
const draggedCard = (page: Page, title: string) =>
  page
    .locator("li.opacity-30")
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });
const draggedTile = (page: Page, name: string) =>
  page.locator("li.opacity-30").filter({ has: page.getByRole("link", { name: tileName(name) }) });
async function waitForDragStart(dragged: Locator) {
  await expect.poll(() => dragged.count(), { timeout: 5000 }).toBeGreaterThan(0);
}

// 用鼠标按住整张卡片，把它拖到另一张卡片的位置上。同一个盒子里才能这样拖；去别的盒子用“移到…”。
async function dragCard(page: Page, fromTitle: string, toTitle: string) {
  const card = sortableIn(cardOf(page, fromTitle));
  const target = cardOf(page, toTitle).getByRole("link").first();
  await card.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  await expect(card).toBeInViewport();
  await expect(target).toBeInViewport();

  const from = await card.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("找不到拖动的起点或终点");

  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  // 先挪一小段，告诉拖动库这确实是在拖
  await page.mouse.move(startX + 14, startY + 14, { steps: 4 });
  await waitForDragStart(draggedCard(page, fromTitle));
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
}

/**
 * 发一组真实的触摸事件：在 from 按下，按住不动 holdMs 这么久（长按），再分 steps 步挪到 to，抬起。
 * checkpoint 在挪到一半和挪完时各调用一次：手指还按着，看得见这一刻有没有卡片被拿起来。
 */
async function touchGesture(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  { holdMs = 0, steps = 16, checkpoint }: { holdMs?: number; steps?: number; checkpoint?: () => Promise<void> } = {},
) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: from.x, y: from.y }],
    });
    if (holdMs > 0) await page.waitForTimeout(holdMs);
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            x: from.x + ((to.x - from.x) * i) / steps,
            y: from.y + ((to.y - from.y) * i) / steps,
          },
        ],
      });
      await page.waitForTimeout(30);
      if (i === Math.floor(steps / 2) || i === steps) await checkpoint?.();
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

// 手指一按上去就往上滑，没有长按。这是在滚页面，不是拖：滑到一半也没有卡片被拿起来
// （卡片上按住就滑还能滚页面，见 arrange-bits.tsx 的 dragSurfaceClass）
async function swipeUp(page: Page, title: string) {
  const card = sortableIn(cardOf(page, title));
  await card.scrollIntoViewIfNeeded();
  const from = await card.boundingBox();
  if (!from) throw new Error("找不到滑动的起点");
  const x = from.x + from.width / 2;
  const y = from.y + from.height / 2;
  await touchGesture(page, { x, y }, { x, y: y - 200 }, {
    steps: 8,
    checkpoint: async () => {
      await expect(page.locator("li.opacity-30")).toHaveCount(0);
    },
  });
}

// 用手指把一项（卡片，或者首页的一格盒子）拖到另一项的位置上：按住不动一会儿（长按），拖动才开始。
// dragged 是被拖的那一项拖起来之后会变淡的列表项，按它等拖动真正开始。
async function touchDrag(page: Page, item: Locator, target: Locator, dragged: Locator) {
  await item.scrollIntoViewIfNeeded();
  await expect(item).toBeInViewport();
  const from = await item.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("找不到拖动的起点或终点");

  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  const endX = to.x + to.width / 2;
  const endY = to.y + to.height / 2;
  await touchGesture(page, { x: startX, y: startY }, { x: endX, y: endY }, {
    holdMs: 400,
    checkpoint: () => waitForDragStart(dragged),
  });
}

// 在首页上把一个盒子拖到另一个盒子的位置上。
async function dragTile(page: Page, fromName: string, toName: string) {
  const fromTile = sortableIn(tileItem(page, fromName));
  const target = tile(page, toName);
  // 刚挪过位置的话，格子还在滑到新位置的动画里。等它停稳了再按，不然按下去时它已经不在了
  await expect
    .poll(
      async () => {
        const before = await fromTile.boundingBox();
        await page.waitForTimeout(200);
        const after = await fromTile.boundingBox();
        return Boolean(
          before &&
            after &&
            Math.abs(before.x - after.x) < 0.5 &&
            Math.abs(before.y - after.y) < 0.5,
        );
      },
      { timeout: 10000 },
    )
    .toBe(true);

  const from = await fromTile.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("找不到拖动的起点或终点");

  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 14, startY + 14, { steps: 4 });
  // 拖动真正开始后，原来位置上的盒子会变淡
  await waitForDragStart(draggedTile(page, fromName));
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
}

async function openOnPhone(page: Page) {
  const phone = await page.context().browser()!.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    storageState: await page.context().storageState(),
  });
  const mobile = await phone.newPage();
  return { phone, mobile };
}

test("还没有盒子时录不了：首页让你先建盒子，表头没有录入，表单、添加页都回首页", async ({ page }) => {
  await open(page, "/");
  await expectSignedIn(page);
  await expect(page.getByText("还没有盒子", { exact: true })).toBeVisible();
  await expect(page.getByText("先建一个盒子，再把喜欢的小物收进去。", { exact: false })).toBeVisible();
  // 录入只能在盒子里进行：表头上没有它，页面上也没有别的入口。没什么可搜的，搜索和筛选也不出
  await expect(page.getByRole("link", { name: /录入/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^筛选/ })).toHaveCount(0);

  // 硬写网址也进不去：没带盒子、带的盒子不存在，都回首页
  for (const path of [
    "/items/new",
    "/items/new?category=game",
    "/items/new?box=00000000-0000-4000-8000-000000000000",
    "/add",
  ]) {
    await open(page, path);
    await expect(page).toHaveURL(/\/$/);
  }

  // 新建盒子的弹窗里没有“顺便放进一些藏品”：没有旧藏品可放
  await open(page, "/");
  await page.getByRole("button", { name: "新建盒子" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("顺便放进一些藏品")).toHaveCount(0);
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toBeHidden();

  // 建了盒子，点开它就能录了
  const created = await createBox(page, BOX);
  await openBox(page, BOX);
  await expect(page.getByText("这个盒还是空的", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "录入", exact: true }).click();
  await expect(page).toHaveURL(/\/add\?box=[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: /手动填写/ }).click();
  await expect(page).toHaveURL(/\/items\/new\?box=[0-9a-f-]{36}$/);
  await openDetails(page);
  // 表单上的盒子就是进来的那个
  await expect(page.getByLabel("盒子", { exact: true })).toHaveValue(boxIdOf(created));
});

test("首页是一个个盒子：点开是里面的东西，再点一件是详情，返回箭头回那个盒子", async ({ page }) => {
  await addItem(page, { category: "唱片", title: ALBUM(1), box: BOX });
  await addItem(page, { category: "唱片", title: ALBUM(2), box: BOX });
  await addItem(page, { category: "游戏", title: GAME(1), box: BOX });

  await open(page, "/");
  await expectSignedIn(page);
  // 首页上不摊开卡片，只有盒子。新录的都在盒子里，所以没有“未装盒”这一格
  await expect(page.locator("main ul.cover-row")).toHaveCount(0);
  await expect(tile(page, "未装盒")).toHaveCount(0);

  // 盒子上写着件数
  const records = tile(page, BOX);
  await expect(records).toHaveAccessibleName(new RegExp(`^${escapeRegExp(BOX)}，3 件$`));
  const path = await records.getAttribute("href");
  expect(path).toMatch(BOX_URL);

  // 点开盒子是里面东西的列表：新放进来的排在最后，也就是录入的先后
  await records.click();
  await expect(page).toHaveURL(/\/boxes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: BOX, exact: true })).toBeVisible();
  expect(own(await titlesIn(page))).toEqual([ALBUM(1), ALBUM(2), GAME(1)]);

  // 再点一件是详情。返回箭头和盒子名都指回这个盒子
  await page.getByRole("link", { name: ALBUM(1), exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("link", { name: "返回" })).toHaveAttribute("href", path!);
  await expect(page.getByRole("link", { name: BOX, exact: true })).toHaveAttribute("href", path!);
});

test("录入时能换成别的盒子，详情页上能回到那个盒子，删掉以后也回到那儿", async ({ page }) => {
  await createBox(page, BOX2);
  const from = await boxPath(page, BOX);
  const target = await boxPath(page, BOX2);

  // 从“唱片”盒进来录一件游戏：表单上的盒子默认是进来的那个，可以换成别的，没有“未装盒”这一项
  await openForm(page, "category=game", boxIdOf(from));
  await openDetails(page);
  const select = page.getByLabel("盒子", { exact: true });
  await expect(select).toHaveValue(boxIdOf(from));
  await expect(select.getByRole("option")).toHaveText(["选一个盒子", BOX, BOX2]);
  await select.selectOption({ label: BOX2 });
  await pickFromCatalog(page, GAME(2));
  await page.getByRole("button", { name: "保存", exact: true }).click();

  // 保存后跳到的详情页上有盒子名，点它打开那个盒子；返回箭头也指回那儿
  await expect(page).toHaveURL(ITEM_URL);
  await expect(page.getByRole("link", { name: BOX2, exact: true })).toHaveAttribute("href", target);
  await expect(page.getByRole("link", { name: "返回" })).toHaveAttribute("href", target);

  // 新放进来的排在盒子的最后
  await open(page, target);
  expect(own(await titlesIn(page))).toEqual([GAME(2)]);

  // 在盒子里的一件，从详情页删掉以后回到那个盒子，它也不在里面了
  await addItem(page, { category: "游戏", title: GAME(3), box: BOX2 });
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(page).toHaveURL((url) => url.pathname === target);
  await expect(page.getByRole("heading", { level: 1, name: BOX2, exact: true })).toBeVisible();
  expect(own(await titlesIn(page))).toEqual([GAME(2)]);
});

test("盒子里拖动卡片调整顺序，刷新后保持", async ({ page }) => {
  await openBox(page, BOX);
  await page.getByRole("button", { name: "整理", exact: true }).click();

  // 把“专辑 2”拖到“专辑 1”的位置上，它就排到了前面
  await dragCard(page, ALBUM(2), ALBUM(1));
  await expect.poll(async () => own(await titlesIn(page))).toEqual([ALBUM(2), ALBUM(1), GAME(1)]);

  await page.getByRole("button", { name: "完成整理" }).click();
  await expect(page.getByRole("button", { name: "整理", exact: true })).toBeVisible();
  await expect(sortables(page)).toHaveCount(0);

  // 整理时卡片还是链接：不拖、只是点一下，照样点开详情
  await openBox(page, BOX);
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await cardOf(page, GAME(1)).getByRole("link").click();
  await expect(page).toHaveURL(ITEM_URL);

  // 顺序是存下来的，刷新之后还在
  await openBox(page, BOX);
  expect(own(await titlesIn(page))).toEqual([ALBUM(2), ALBUM(1), GAME(1)]);
});

test("用“移到…”把卡片挪到别的盒子；“移到…”里没有未装盒", async ({ page }) => {
  await openBox(page, BOX);
  await page.getByRole("button", { name: "整理", exact: true }).click();

  // 每件藏品都要在一个盒子里，所以只能挪到别的盒子，没有“移到未装盒”
  const move = cardOf(page, ALBUM(2)).getByRole("combobox", { name: "移到…" });
  await expect(move.getByRole("option", { name: /未装盒/ })).toHaveCount(0);
  await move.selectOption({ label: `移到「${BOX2}」` });
  await expect.poll(async () => own(await titlesIn(page))).toEqual([ALBUM(1), GAME(1)]);

  await page.getByRole("button", { name: "完成整理" }).click();
  await openBox(page, BOX2);
  expect(await titlesIn(page)).toEqual([GAME(2), ALBUM(2)]);
});

test("手机上用“移到…”和手指拖动", async ({ page }) => {
  const { phone, mobile } = await openOnPhone(page);
  try {
    // 手机上盒子页的表头只有两行：标题那一行是返回、名字、录入（一颗加号）和“整理”，下面是搜索和筛选。
    // 排序和“新建子盒”收在“整理”里（和首页的排序一样）：平时不画，点了“整理”才出来
    await openBox(mobile, BOX2);
    const add = mobile.getByRole("link", { name: "录入", exact: true });
    await expect(add).toHaveAttribute("href", /\/add\?box=[0-9a-f-]{36}$/);
    await expect(mobile.getByRole("combobox", { name: `${BOX2}的排序` })).toHaveCount(0);
    await expect(mobile.getByRole("button", { name: "新建子盒" })).toHaveCount(0);
    // 第一张卡片从屏幕上面四分之一刚过一点就开始。表头多一行的时候要到将近三分之一才见得到藏品
    const firstCard = mobile.locator("main ul.cover-row > li").first();
    expect((await firstCard.boundingBox())!.y).toBeLessThan(844 / 4 + 20);
    await mobile.getByRole("button", { name: "整理", exact: true }).tap();
    await expect(mobile.getByRole("combobox", { name: `${BOX2}的排序` })).toBeVisible();
    await expect(mobile.getByRole("button", { name: "新建子盒" })).toBeVisible();
    await expect(add).toHaveCount(0);

    // “移到…”里只有别的盒子：在自己的盒子里调先后是拖着排，没有“本盒最前、最后”
    const move = cardOf(mobile, ALBUM(2)).getByRole("combobox", { name: "移到…" });
    await expect(move.getByRole("option", { name: "本盒最前" })).toHaveCount(0);
    await expect(move.getByRole("option", { name: "本盒最后" })).toHaveCount(0);
    await move.selectOption({ label: `移到「${BOX}」` });
    await expect.poll(() => titlesIn(mobile)).toEqual([GAME(2)]);
    await mobile.getByRole("button", { name: "完成整理" }).tap();

    await openBox(mobile, BOX);
    await mobile.getByRole("button", { name: "整理", exact: true }).tap();
    // 手机上要长按才能拖，提示里也这么说
    await expect(mobile.getByRole("status").filter({ hasText: "长按卡片拖动" })).toBeVisible();

    // 一按上去就滑动是滚页面，不是拖：页面滚起来了，滑的过程中没有卡片被拿起来，顺序也没变
    const beforeSwipe = own(await titlesIn(mobile));
    await mobile.evaluate(() => window.scrollTo(0, 0));
    await swipeUp(mobile, ALBUM(2));
    await expect.poll(() => mobile.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(own(await titlesIn(mobile))).toEqual(beforeSwipe);

    // 长按卡片再拖：“游戏 1”拖到“专辑 1”上，排到了它前面
    await mobile.evaluate(() => window.scrollTo(0, 0));
    await touchDrag(
      mobile,
      sortableIn(cardOf(mobile, GAME(1))),
      cardOf(mobile, ALBUM(1)).getByRole("link").first(),
      draggedCard(mobile, GAME(1)),
    );
    await expect.poll(async () => own(await titlesIn(mobile))).toEqual([GAME(1), ALBUM(1), ALBUM(2)]);

    // 去别的盒子
    await cardOf(mobile, GAME(1))
      .getByRole("combobox", { name: "移到…" })
      .selectOption({ label: `移到「${BOX2}」` });
    await expect.poll(async () => own(await titlesIn(mobile))).toEqual([ALBUM(1), ALBUM(2)]);
    await mobile.getByRole("button", { name: "完成整理" }).tap();

    await openBox(mobile, BOX);
    expect(own(await titlesIn(mobile))).toEqual([ALBUM(1), ALBUM(2)]);
    await openBox(mobile, BOX2);
    expect(own(await titlesIn(mobile))).toEqual([GAME(2), GAME(1)]);
  } finally {
    await phone.close();
  }
});

test("每个盒子可以按最近录入、最近入手或者名称来排；排好了也能拖，拖了就以拖完的顺序为准", async ({ page }) => {
  // 四件藏品。名称按拼音是 红楼梦 < 活着 < 三体，英文排在中文后面；
  // 按字符编码排会是另一回事（一、三、活、红），所以这里能看出排的是不是拼音
  const T = {
    1: `活着 ${run}`,
    2: `三体 ${run}`,
    3: `红楼梦 ${run}`,
    4: `Zelda ${run}`,
  } as const;

  await createBox(page, SORTED_BOX);
  // 录入的先后是 2、3、1、4；入手的先后是 1（2022）、2（2021）、3（2020），4 没填
  await addItem(page, { category: "唱片", title: T[2], box: SORTED_BOX, acquired: "2021" });
  await addItem(page, { category: "唱片", title: T[3], box: SORTED_BOX, acquired: "2020" });
  await addItem(page, { category: "唱片", title: T[1], box: SORTED_BOX, acquired: "2022" });
  await addItem(page, { category: "唱片", title: T[4], box: SORTED_BOX });

  const path = await boxPath(page, SORTED_BOX);
  await open(page, path);
  const sort = page.getByRole("combobox", { name: `${SORTED_BOX}的排序` });
  const order = async () => titlesIn(page);
  // 默认是手动排列：新放进来的排在盒子的最后，也就是录入的先后
  await expect(sort).toHaveValue("manual");
  expect(await order()).toEqual([T[2], T[3], T[1], T[4]]);

  await sort.selectOption("recent");
  await expect.poll(order).toEqual([T[4], T[1], T[3], T[2]]);
  await sort.selectOption("acquired");
  // 没填入手日期的在最后
  await expect.poll(order).toEqual([T[1], T[2], T[3], T[4]]);
  await sort.selectOption("title");
  await expect.poll(order).toEqual([T[3], T[1], T[2], T[4]]);

  // 搜索结果按名称排也是同一个规则（别的用例留下的藏品也在这批结果里，只看这四件）
  await open(page, `/?q=${run}&sort=title`);
  const found = own(
    await page
      .getByRole("main")
      .locator("a[aria-label]")
      .evaluateAll((links) => links.map((link) => link.getAttribute("aria-label"))),
  );
  const wanted = Object.values(T) as readonly string[];
  expect(found.filter((title) => wanted.includes(title))).toEqual([T[3], T[1], T[2], T[4]]);

  // 选的排序是存下来的：刷新之后还是按名称
  await openBox(page, SORTED_BOX);
  await expect(sort).toHaveValue("title");
  expect(await order()).toEqual([T[3], T[1], T[2], T[4]]);

  // 排好了也能拖：整理时整张卡片能拖着走，提示说明拖了以后以拖完的顺序为准。
  // 在自己的盒子里调先后只有拖着排这一条路，“移到…”里没有“本盒最前、最后”
  await page.getByRole("button", { name: "整理", exact: true }).click();
  // 拖动库自己也会往页面上放一条给读屏软件的提示，所以按文字找
  const hint = (text: string) => page.getByRole("status").filter({ hasText: text });
  await expect(hint("这个盒现在按「名称」排")).toBeVisible();
  await expect(sortables(page).first()).toBeVisible();
  const moveTo = cardOf(page, T[1]).getByRole("combobox", { name: "移到…" });
  await expect(moveTo.getByRole("option", { name: "本盒最前" })).toHaveCount(0);
  await expect(moveTo.getByRole("option", { name: "本盒最后" })).toHaveCount(0);

  // 把“Zelda”拖到“红楼梦”上：它排到了最前，其余的还是名称的先后。
  // 拖完以后就以拖完的顺序为准，排序成了手动排列
  await dragCard(page, T[4], T[3]);
  await expect.poll(order).toEqual([T[4], T[3], T[1], T[2]]);
  await expect(sort).toHaveValue("manual");
  await expect(hint("这个盒现在按")).toHaveCount(0);
  await expect(hint("按住卡片拖动")).toBeVisible();

  // 存下来了：完成整理、刷新之后还是这个顺序
  await page.getByRole("button", { name: "完成整理" }).click();
  await openBox(page, SORTED_BOX);
  await expect(sort).toHaveValue("manual");
  expect(await order()).toEqual([T[4], T[3], T[1], T[2]]);

  // 自动排的盒子里再拖一次也一样：按最近录入排好，把“三体”拖到“Zelda”上。
  // 以看到的顺序为准，它排到了最前，其余的先后不变，排序同样成了手动排列
  await chooseSort(sort, "recent");
  await expect.poll(order).toEqual([T[4], T[1], T[3], T[2]]);
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await dragCard(page, T[2], T[4]);
  await expect.poll(order).toEqual([T[2], T[4], T[1], T[3]]);
  await expect(sort).toHaveValue("manual");
  await page.getByRole("button", { name: "完成整理" }).click();
  await openBox(page, SORTED_BOX);
  expect(await order()).toEqual([T[2], T[4], T[1], T[3]]);

  // 来回切换排序只换排法、不动位置：改回手动排列，看到的又是自己排的那个顺序，也就是刚才拖完之后的那个
  await chooseSort(sort, "title");
  await expect.poll(order).toEqual([T[3], T[1], T[2], T[4]]);
  await chooseSort(sort, "manual");
  await expect.poll(order).toEqual([T[2], T[4], T[1], T[3]]);
  await openBox(page, SORTED_BOX);
  expect(await order()).toEqual([T[2], T[4], T[1], T[3]]);
});

test("以前没装盒的旧藏品：首页留着“未装盒”那一格，里面不能录入，只能挪进盒子，挪完那一格就没了", async ({ page }) => {
  await unbox(ALBUM(2));

  await open(page, "/");
  const unassigned = tile(page, "未装盒");
  await expect(unassigned).toHaveAccessibleName(/^未装盒，1 件$/);

  // 还有旧藏品没装盒时，新建盒子可以顺便把其中一类放进去
  await page.getByRole("button", { name: "新建盒子" }).click();
  await expect(page.getByRole("dialog").getByLabel("顺便放进一些藏品")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

  await unassigned.click();
  await expect(page).toHaveURL(/\/boxes\/unassigned$/);
  await expect(page.getByRole("heading", { level: 1, name: "未装盒" })).toBeVisible();
  await expect(page.getByRole("link", { name: ALBUM(2), exact: true })).toBeVisible();
  // 不能往“未装盒”里录
  await expect(page.getByRole("link", { name: /录入/ })).toHaveCount(0);

  await page.getByRole("button", { name: "整理", exact: true }).click();
  // 它没有自己的顺序，所以卡片拖不了
  await expect(sortables(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "把藏品放进盒子" })).toBeVisible();
  // “移到…”里只有各个盒子
  const move = cardOf(page, ALBUM(2)).getByRole("combobox", { name: "移到…" });
  await expect(move.getByRole("option")).toHaveText([
    "移到…",
    `移到「${BOX}」`,
    `移到「${BOX2}」`,
    `移到「${SORTED_BOX}」`,
  ]);
  await move.selectOption({ label: `移到「${BOX}」` });
  await expect(page.getByRole("link", { name: ALBUM(2), exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "完成整理" }).click();

  // 挪完之后首页上不再有“未装盒”；它排在那个盒子的最后
  await open(page, "/");
  await expect(tile(page, "未装盒")).toHaveCount(0);
  await openBox(page, BOX);
  expect(own(await titlesIn(page))).toEqual([ALBUM(1), ALBUM(2)]);
});

test("搜索和筛选时还是跨所有盒子的平铺列表；在盒子里搜只找这个盒子", async ({ page }) => {
  await open(page, `/?q=${run}`);
  await expect(page.getByRole("link", { name: GAME(1), exact: true })).toBeVisible();
  // 首页上不再是盒子
  await expect(anyTile(page)).toHaveCount(0);
  const titles = await page
    .getByRole("main")
    .locator("a[aria-label]")
    .evaluateAll((links) => links.map((link) => link.getAttribute("aria-label")));
  expect(titles).toEqual(expect.arrayContaining([ALBUM(1), ALBUM(2), GAME(1), GAME(2)]));

  // 在盒子里搜：只在这个盒子里找
  const path = await boxPath(page, BOX);
  await open(page, `${path}?q=${encodeURIComponent(ALBUM(1))}`);
  await expect(page.getByRole("link", { name: ALBUM(1), exact: true })).toBeVisible();
  // 只有这一张卡片（页面上的“返回”也是个链接，所以只数卡片）
  await expect(page.locator("main ul.cover-row > li a[aria-label]")).toHaveCount(1);
  await open(page, `${path}?q=${encodeURIComponent(GAME(2))}`);
  // “游戏 2”在别的盒子里
  await expect(page.getByText("没有符合条件的藏品")).toBeVisible();
});

test("首页整理盒子：重命名、拖着排", async ({ page }) => {
  await open(page, "/");
  // 建得早的盒子排在前面
  expect(await isBefore(page, BOX, BOX2)).toBe(true);

  await page.getByRole("button", { name: "整理", exact: true }).click();
  // 排先后只有拖着排这一条路，没有上移、下移
  await expect(page.getByRole("button", { name: "上移" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "下移" })).toHaveCount(0);

  // 重命名
  await tileItem(page, BOX).getByRole("button", { name: "重命名" }).click();
  const rename = page.getByRole("dialog");
  await rename.getByLabel("名字").fill(BOX_RENAMED);
  await rename.getByRole("button", { name: "保存" }).click();
  await expect(rename).toBeHidden();
  await expect(tile(page, BOX_RENAMED)).toBeVisible();

  // 名字重复时不让保存
  await tileItem(page, BOX_RENAMED).getByRole("button", { name: "重命名" }).click();
  await page.getByRole("dialog").getByLabel("名字").fill(BOX2);
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(
    page.getByRole("dialog").getByText("已经有一个叫这个名字的盒子了"),
  ).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

  // 拖着排：按住“游戏”这一格拖到“黑胶”上，它排到了前面
  await dragTile(page, BOX2, BOX_RENAMED);
  await expect.poll(() => isBefore(page, BOX2, BOX_RENAMED)).toBe(true);

  // 再按住“黑胶”拖回“游戏”上，它回到了前面
  await dragTile(page, BOX_RENAMED, BOX2);
  await expect.poll(() => isBefore(page, BOX_RENAMED, BOX2)).toBe(true);

  await page.getByRole("button", { name: "完成整理" }).click();
  // 先后是存下来的
  await open(page, "/");
  expect(await isBefore(page, BOX_RENAMED, BOX2)).toBe(true);
});

test("删除里面还有东西的盒子要先选挪到哪儿，东西整体挪过去；没有别的盒子时不让删", async ({ page }) => {
  // “游戏”盒里有两件。选好挪到哪儿之前不能删
  await open(page, "/");
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await tileItem(page, BOX2).getByRole("button", { name: "删除", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("2 件藏品不会被删");
  const remove = confirm.getByRole("button", { name: "删除" });
  await expect(remove).toBeDisabled();
  await confirm.getByLabel("挪到哪个盒子").selectOption({ label: BOX_RENAMED });
  await remove.click();
  await expect(tile(page, BOX2)).toHaveCount(0);

  // 东西整体挪到了“黑胶”盒的最后，顺序不变
  await openBox(page, BOX_RENAMED);
  expect(own(await titlesIn(page))).toEqual([ALBUM(1), ALBUM(2), GAME(2), GAME(1)]);

  // 把“排序”盒也删了，东西照样挪过去。之后就只剩一个盒子了
  await open(page, "/");
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await tileItem(page, SORTED_BOX).getByRole("button", { name: "删除", exact: true }).click();
  await confirm.getByLabel("挪到哪个盒子").selectOption({ label: BOX_RENAMED });
  await confirm.getByRole("button", { name: "删除" }).click();
  await expect(tile(page, SORTED_BOX)).toHaveCount(0);

  // 只剩这一个盒子、里面还有东西：没有别的地方能放它们，不让删
  await tileItem(page, BOX_RENAMED).getByRole("button", { name: "删除", exact: true }).click();
  await expect(confirm).toContainText("没有别的盒子能放它们");
  await expect(confirm.getByRole("button", { name: "删除" })).toBeDisabled();
  await confirm.getByRole("button", { name: "取消" }).click();
  await expect(confirm).toBeHidden();

  await page.getByRole("button", { name: "完成整理" }).click();
  await openBox(page, BOX_RENAMED);
  expect(own(await titlesIn(page))).toHaveLength(8);
});

test("手机上首页一打开就是盒子，“新建盒子”就在格子里，其余的收在面板和菜单里", async ({ page }) => {
  const { phone, mobile } = await openOnPhone(page);
  try {
    await open(mobile, "/");
    // 搜索和筛选一行，往下就是盒子：第一格在屏幕上面三分之一以内
    const first = anyTile(mobile).first();
    await expect(first).toBeInViewport();
    expect((await first.boundingBox())!.y).toBeLessThan(844 / 3);

    // 表头上没有“录入”：录入只能在盒子里进行，入口在每个盒子的页面上。
    // 换主题和退出登录收在“⋯”里
    await expect(mobile.getByRole("link", { name: "录入" })).toHaveCount(0);
    await expect(mobile.getByRole("button", { name: "退出登录" })).toHaveCount(0);
    await mobile.getByRole("button", { name: "更多" }).tap();
    const menu = mobile.getByRole("menu");
    await expect(menu.getByRole("menuitem", { name: "切换深色和浅色" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "退出登录" })).toBeVisible();
    await mobile.keyboard.press("Escape");
    await expect(menu).toBeHidden();

    // 类别、排序这些不在明面上，在筛选面板里；面板贴着屏幕底边
    await expect(mobile.getByRole("combobox", { name: "类别" })).toHaveCount(0);
    await mobile.getByRole("button", { name: /^筛选/ }).tap();
    const sheet = mobile.getByRole("dialog", { name: "筛选" });
    await expect(sheet).toBeVisible();
    // 面板是从下面滑上来的，等它停稳，下边缘贴着屏幕底边
    await expect
      .poll(async () => {
        const panel = await sheet.boundingBox();
        return panel ? Math.round(panel.y + panel.height) : 0;
      })
      .toBe(844);
    await expect(sheet.getByRole("combobox", { name: "类别" })).toBeVisible();
    await expect(sheet.getByRole("combobox", { name: "排序" })).toBeVisible();

    // 在面板里选了类别，首页变成平铺的列表；收起来之后条件列在搜索框下面
    await sheet.getByRole("combobox", { name: "类别" }).selectOption("music");
    await sheet.getByRole("button", { name: "完成" }).tap();
    await expect(sheet).toBeHidden();
    await expect(mobile.getByRole("button", { name: /^筛选，已选 1 项$/ })).toBeVisible();
    await expect(mobile.getByRole("button", { name: "去掉「唱片」" })).toBeVisible();
    await expect(anyTile(mobile)).toHaveCount(0);
    await mobile.getByRole("link", { name: "清除筛选" }).tap();
    await expect(mobile).toHaveURL(/\/$/);
    await expect(anyTile(mobile).first()).toBeVisible();

    // “新建盒子”平时就在格子最后；进了整理模式，“完成整理”吸在顶上
    await expect(mobile.getByRole("button", { name: "新建盒子" })).toBeVisible();
    await mobile.getByRole("button", { name: "整理", exact: true }).tap();
    const done = mobile.getByRole("button", { name: "完成整理" });
    await mobile.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }),
    );
    await expect(done).toBeInViewport();
    await done.tap();
    await expect(mobile.getByRole("button", { name: "整理", exact: true })).toBeVisible();
  } finally {
    await phone.close();
  }
});

test("首页的盒子可以按最近新建或者名称来排；排好了也能拖，拖了就以拖完的顺序为准", async ({ page }) => {
  // 四个盒子。名称按拼音是 红楼梦 < 活着 < 三体，英文排在中文后面；之前留下来的“黑胶”排在它们前面。
  // 按字符编码排会是另一回事，所以这里能看出排的是不是拼音
  const B = {
    1: `三体 ${run}`,
    2: `红楼梦 ${run}`,
    3: `Zelda ${run}`,
    4: `活着 ${run}`,
  } as const;
  const byName = [BOX_RENAMED, B[2], B[4], B[1], B[3]];
  // 新建的先后是 1、2、3、4，和名称的先后不一样
  for (const name of Object.values(B)) await createBox(page, name);

  await open(page, "/");
  const sort = page.getByRole("combobox", { name: "盒子的排序", exact: true });
  // 默认是手动排列：新建的排在最后，也就是新建的先后
  await expect(sort).toHaveValue("manual");
  expect(await tileOrder(page)).toEqual([BOX_RENAMED, B[1], B[2], B[3], B[4]]);

  // 手动挪一下：把“活着”拖到“Zelda”前面
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await dragTile(page, B[4], B[3]);
  await expect.poll(() => tileOrder(page)).toEqual([BOX_RENAMED, B[1], B[2], B[4], B[3]]);
  await page.getByRole("button", { name: "完成整理" }).click();

  await sort.selectOption("title");
  await expect.poll(() => tileOrder(page)).toEqual(byName);
  await sort.selectOption("recent");
  await expect.poll(() => tileOrder(page)).toEqual([B[4], B[3], B[2], B[1], BOX_RENAMED]);

  // 选的排序是存下来的：刷新之后还是按最近新建
  await open(page, "/");
  await expect(sort).toHaveValue("recent");
  expect(await tileOrder(page)).toEqual([B[4], B[3], B[2], B[1], BOX_RENAMED]);

  // 排好了也能拖：整理时整格盒子能拖着走，提示说明拖了以后以拖完的顺序为准；重命名、删除照常
  await page.getByRole("button", { name: "整理", exact: true }).click();
  // 拖动库自己也会往页面上放一条给读屏软件的提示，所以按文字找
  const hint = (text: string) => page.getByRole("status").filter({ hasText: text });
  await expect(hint("盒子现在按「最近新建」排")).toBeVisible();
  await expect(sortables(page).first()).toBeVisible();
  await expect(tileItem(page, B[1]).getByRole("button", { name: "重命名" })).toBeVisible();

  // 把“黑胶”拖到“活着”上：它排到了最前，其余的还是最近新建的先后。
  // 拖完以后就以拖完的顺序为准，排序成了手动排列
  await dragTile(page, BOX_RENAMED, B[4]);
  await expect.poll(() => tileOrder(page)).toEqual([BOX_RENAMED, B[4], B[3], B[2], B[1]]);
  await expect(sort).toHaveValue("manual");
  await expect(hint("盒子现在按")).toHaveCount(0);
  await expect(hint("按住盒子拖动")).toBeVisible();

  // 存下来了：完成整理、刷新之后还是这个顺序
  await page.getByRole("button", { name: "完成整理" }).click();
  await open(page, "/");
  await expect(sort).toHaveValue("manual");
  expect(await tileOrder(page)).toEqual([BOX_RENAMED, B[4], B[3], B[2], B[1]]);

  // 自动排的时候再拖一次也一样：按名称排好，把“三体”拖到“活着”前面（往前挪一位），其余的先后不变，排序成了手动排列
  await sort.selectOption("title");
  await expect.poll(() => tileOrder(page)).toEqual(byName);
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await dragTile(page, B[1], B[4]);
  await expect.poll(() => tileOrder(page)).toEqual([BOX_RENAMED, B[2], B[1], B[4], B[3]]);
  await expect(sort).toHaveValue("manual");
  await page.getByRole("button", { name: "完成整理" }).click();

  // 来回切换排序只换排法、不动位置：改回手动排列，看到的又是自己排的那个顺序，也就是刚才拖完之后的那个
  await chooseSort(sort, "title");
  await expect.poll(() => tileOrder(page)).toEqual(byName);
  await chooseSort(sort, "manual");
  await expect.poll(() => tileOrder(page)).toEqual([BOX_RENAMED, B[2], B[1], B[4], B[3]]);
  await open(page, "/");
  expect(await tileOrder(page)).toEqual([BOX_RENAMED, B[2], B[1], B[4], B[3]]);

  // 手机上顶上那一行只放得下搜索、筛选和“整理”：“排序”进到整理之后才出来，在提示那一行的开头
  const { phone, mobile } = await openOnPhone(page);
  try {
    await open(mobile, "/");
    await expect(mobile.getByRole("combobox", { name: "盒子的排序" })).toHaveCount(0);
    await mobile.getByRole("button", { name: "整理", exact: true }).tap();
    const mobileSort = mobile.getByRole("combobox", { name: "盒子的排序", exact: true });
    await expect(mobileSort).toBeVisible();
    await mobileSort.selectOption("title");
    await expect(mobileSort).toHaveValue("title");
    await expect.poll(() => tileOrder(mobile)).toEqual(byName);

    // 手机上盒子也是长按再拖，提示里这么说：长按“红楼梦”拖到“黑胶”上，排到了它前面，排序成了手动排列
    await expect(mobile.getByRole("status").filter({ hasText: "长按盒子拖动" })).toBeVisible();
    await touchDrag(
      mobile,
      sortableIn(tileItem(mobile, B[2])),
      tile(mobile, BOX_RENAMED),
      draggedTile(mobile, B[2]),
    );
    await expect.poll(() => tileOrder(mobile)).toEqual([B[2], BOX_RENAMED, B[4], B[1], B[3]]);
    await expect(mobileSort).toHaveValue("manual");
  } finally {
    await phone.close();
  }
});

test("盒子里可以放子盒子（不限层级）：面包屑、同级不重名、汇总件数与盒内搜索覆盖子盒子", async ({
  page,
}) => {
  const CHILD_A = `子盒甲 ${run}`;
  const CHILD_B = `子盒乙 ${run}`;
  const DEEP = `三层 ${run}`;
  const OTHER_TOP = `三体 ${run}`;

  // 回到主盒子，在里面新建两个子盒子
  const parentPath = await openBox(page, BOX_RENAMED);
  for (const name of [CHILD_A, CHILD_B]) {
    await page.getByRole("button", { name: "新建子盒" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("名字").fill(name);
    await dialog.getByRole("button", { name: "新建" }).click();
    await expect(dialog).toBeHidden();
    await expect(tile(page, name)).toBeVisible();
  }

  // 同级不能重名
  await page.getByRole("button", { name: "新建子盒" }).click();
  await page.getByRole("dialog").getByLabel("名字").fill(CHILD_A);
  await page.getByRole("dialog").getByRole("button", { name: "新建" }).click();
  await expect(
    page.getByRole("dialog").getByText("已经有一个叫这个名字的盒子了"),
  ).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

  // 不同父盒下允许同名子盒
  await openBox(page, OTHER_TOP);
  await page.getByRole("button", { name: "新建子盒" }).click();
  await page.getByRole("dialog").getByLabel("名字").fill(CHILD_A);
  await page.getByRole("dialog").getByRole("button", { name: "新建" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(tile(page, CHILD_A)).toBeVisible();

  // 进到子盒甲里，再建一层“三层”子盒
  await open(page, parentPath);
  const childAHref = await tile(page, CHILD_A).getAttribute("href");
  expect(childAHref).toMatch(BOX_URL);
  await open(page, childAHref!);
  await expect(page.getByRole("navigation", { name: "盒子路径" })).toContainText(BOX_RENAMED);
  await expect(page.getByRole("link", { name: "返回" })).toHaveAttribute("href", parentPath);

  await page.getByRole("button", { name: "新建子盒" }).click();
  await page.getByRole("dialog").getByLabel("名字").fill(DEEP);
  await page.getByRole("dialog").getByRole("button", { name: "新建" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  const deepHref = await tile(page, DEEP).getAttribute("href");
  expect(deepHref).toMatch(BOX_URL);
  await open(page, deepHref!);
  const crumb = page.getByRole("navigation", { name: "盒子路径" });
  await expect(crumb.getByRole("link", { name: "我的盒子" })).toHaveAttribute("href", "/");
  await expect(crumb.getByRole("link", { name: BOX_RENAMED })).toHaveAttribute("href", parentPath);
  await expect(crumb.getByRole("link", { name: CHILD_A })).toHaveAttribute("href", childAHref!);

  // 把主盒里的一件藏品（游戏 1）挪进三级子盒里
  await open(page, parentPath);
  await expect(page.getByRole("heading", { level: 2, name: "子盒子" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "藏品" })).toBeVisible();
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await cardOf(page, GAME(1))
    .getByRole("combobox", { name: "移到…" })
    .selectOption({ label: `移到「${BOX_RENAMED} / ${CHILD_A} / ${DEEP}」` });
  await expect(cardOf(page, GAME(1))).toHaveCount(0);
  await page.getByRole("button", { name: "完成整理" }).click();

  // 汇总件数包含所有子盒子：子盒甲本身没直接藏品，仍显示“1 盒 · 1 件”；主盒显示“2 盒 · 8 件”
  await open(page, parentPath);
  await expect(tile(page, CHILD_A)).toHaveAccessibleName(
    new RegExp(`^${escapeRegExp(CHILD_A)}，1 盒 · 1 件$`),
  );
  await open(page, "/");
  await expect(tile(page, BOX_RENAMED)).toHaveAccessibleName(
    new RegExp(`^${escapeRegExp(BOX_RENAMED)}，2 盒 · 8 件$`),
  );

  // 在主盒里搜三级子盒里的藏品，也能搜到；点进详情页看到完整路径徽标
  await open(page, `${parentPath}?q=${encodeURIComponent(GAME(1))}`);
  await expect(page.getByRole("link", { name: GAME(1), exact: true })).toBeVisible();
  await page.getByRole("link", { name: GAME(1), exact: true }).click();
  await expect(page).toHaveURL(ITEM_URL);
  await expect(
    page.getByRole("link", { name: `${BOX_RENAMED} / ${CHILD_A} / ${DEEP}`, exact: true }),
  ).toHaveAttribute("href", deepHref!);
});

test("子盒子整理：拖动排先后、跨层移动与删除含子盒子的盒子", async ({ page }) => {
  const CHILD_A = `子盒甲 ${run}`;
  const CHILD_B = `子盒乙 ${run}`;
  const DEEP = `三层 ${run}`;
  const OTHER_TOP = `三体 ${run}`;
  const TARGET_TOP = `红楼梦 ${run}`;

  // 在主盒里整理子盒子：把“子盒乙”拖到“子盒甲”前面，刷新后保持
  const parentPath = await openBox(page, BOX_RENAMED);
  expect(await tileOrder(page)).toEqual([CHILD_A, CHILD_B]);
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await dragTile(page, CHILD_B, CHILD_A);
  await expect.poll(() => tileOrder(page)).toEqual([CHILD_B, CHILD_A]);
  await page.getByRole("button", { name: "完成整理" }).click();

  await open(page, parentPath);
  expect(await tileOrder(page)).toEqual([CHILD_B, CHILD_A]);

  // 把“子盒乙”移回首页顶层
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await tileItem(page, CHILD_B)
    .getByRole("combobox", { name: "移到…" })
    .selectOption({ label: "移到首页" });
  await expect(tile(page, CHILD_B)).toHaveCount(0);
  await page.getByRole("button", { name: "完成整理" }).click();

  // 首页上出现“子盒乙”；再把它从首页移进“红楼梦”盒子里
  await open(page, "/");
  await expect(tile(page, CHILD_B)).toBeVisible();
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await tileItem(page, CHILD_B)
    .getByRole("combobox", { name: "移到…" })
    .selectOption({ label: `移到「${TARGET_TOP}」` });
  await expect(tile(page, CHILD_B)).toHaveCount(0);
  await page.getByRole("button", { name: "完成整理" }).click();

  // “红楼梦”盒里没有直接藏品、只有子盒“子盒乙”：删除它时可以把子盒挪回首页顶层
  await open(page, "/");
  await expect(tile(page, TARGET_TOP)).toHaveAccessibleName(
    new RegExp(`^${escapeRegExp(TARGET_TOP)}，1 个子盒$`),
  );
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await tileItem(page, TARGET_TOP).getByRole("button", { name: "删除", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("1 个子盒子不会被删");
  await confirm.getByLabel("子盒子挪到哪里").selectOption({ label: "首页（变成顶层盒子）" });
  await confirm.getByRole("button", { name: "删除" }).click();
  await expect(confirm).toBeHidden();
  await expect(tile(page, TARGET_TOP)).toHaveCount(0);
  await page.getByRole("button", { name: "完成整理" }).click();

  await open(page, "/");
  await expect(tile(page, CHILD_B)).toBeVisible();

  // 删掉“子盒甲”（只有子盒“三层”，没有直接藏品）并挪到“三体”里，
  // 先确认：把主盒里的“子盒甲”移到已有同名“子盒甲”的“三体”里会被拦住
  await open(page, parentPath);
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await tileItem(page, CHILD_A)
    .getByRole("combobox", { name: "移到…" })
    .selectOption({ label: `移到「${OTHER_TOP}」` });
  await expect(page.getByText(`已经有一个叫「${CHILD_A}」的盒子了`)).toBeVisible();
  // 被拦住后它仍在主盒里
  await expect(tile(page, CHILD_A)).toBeVisible();

  // 改把“子盒甲”删掉，把它的子盒“三层”挪回主盒（父盒本身是合法目标）
  await tileItem(page, CHILD_A).getByRole("button", { name: "删除", exact: true }).click();
  const deleteChild = page.getByRole("alertdialog");
  await deleteChild.getByLabel("子盒子挪到哪里").selectOption({ label: BOX_RENAMED });
  await deleteChild.getByRole("button", { name: "删除" }).click();
  await expect(deleteChild).toBeHidden();
  await page.getByRole("button", { name: "完成整理" }).click();

  await open(page, parentPath);
  await expect(tile(page, CHILD_A)).toHaveCount(0);
  await expect(tile(page, DEEP)).toHaveAccessibleName(
    new RegExp(`^${escapeRegExp(DEEP)}，1 件$`),
  );

  // 搜索筛选时子盒区不渲染，页头不再出现无响应的“新建子盒”按钮；清掉搜索后恢复
  await expect(page.getByRole("button", { name: "新建子盒" })).toBeVisible();
  await page.getByRole("searchbox", { name: "搜索" }).fill(GAME(1));
  await expect(page.getByRole("button", { name: "新建子盒" })).toHaveCount(0);
  await page.getByRole("button", { name: "清空搜索" }).click();
  await expect(page.getByRole("button", { name: "新建子盒" })).toBeVisible();
});
