import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectSignedIn, login, logout, open, openDetails, pickDate } from "./helpers";

// 每次运行用不一样的名字，反复跑也不会互相干扰。
const run = Date.now().toString(36);
const AREA = `唱片区 ${run}`;
const AREA_RENAMED = `黑胶架 ${run}`;
const SHELF = `游戏架 ${run}`;
const ALBUM = (n: number) => `专辑 ${n} ${run}`;
const GAME = (n: number) => `游戏 ${n} ${run}`;
const SORTED_AREA = `排序区 ${run}`;

// 拖动的时候要同时看见起点和终点，所以把窗口开得高一些。
const VIEWPORT = { width: 1280, height: 1500 };
test.use({ viewport: VIEWPORT });

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await login(page);
});

test.afterEach(async ({ page }) => {
  const logoutButton = page.getByRole("button", { name: "退出登录" });
  if (await logoutButton.isVisible().catch(() => false)) await logout(page);
});

const section = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

// 一个区里卡片从左到右、从上到下的标题
const titlesIn = (area: Locator) =>
  area.getByRole("link").evaluateAll((links) =>
    links.map((link) => link.getAttribute("aria-label")),
  );

// 只留这次运行创建的藏品（标题都以 run 结尾）。未归类里还有示例数据和别的测试留下的。
const own = (titles: (string | null)[]) =>
  titles.filter((title): title is string => Boolean(title && title.endsWith(run)));

// 整理时每张卡片是一个列表项，里面只有一个链接，就是卡片本身。
const cardOf = (page: Page, title: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });

// 把首页上所有的展示区删掉，里面的藏品回到未归类。
async function removeAllAreas(page: Page) {
  const arrange = page.getByRole("button", { name: "整理", exact: true });
  if (!(await arrange.isVisible().catch(() => false))) return;
  await arrange.click();
  const remove = page.getByRole("button", { name: "删除", exact: true });
  // 每删一个区页面都会重新渲染，所以每次都重新找第一个
  for (let i = 0; i < 30 && (await remove.first().isVisible().catch(() => false)); i++) {
    await remove.first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
    await expect(page.getByRole("alertdialog")).toBeHidden();
  }
  await page.getByRole("button", { name: "完成整理" }).click();
}

// 把这次运行创建的藏品都删掉，测试数据库不会越跑越大。
async function removeOwnItems(page: Page) {
  await open(page, `/?q=${run}`);
  for (let i = 0; i < 20; i++) {
    // 名字以 run 结尾的才是这次运行的
    const first = page.locator(`main a[aria-label$="${run}"]`).first();
    if (!(await first.isVisible().catch(() => false))) return;
    // 直接打开藏品的地址，比点卡片稳
    const href = await first.getAttribute("href");
    if (!href) return;
    await open(page, href);
    await page.getByRole("button", { name: "删除", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
    await expect(page).toHaveURL(/\/$/);
    await open(page, `/?q=${run}`);
  }
}

// 开始前清一次，保证一开始是“没有展示区”的状态；结束后再清一次，不留垃圾。
async function cleanup(page: Page) {
  await open(page, "/");
  await removeAllAreas(page);
  await removeOwnItems(page);
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ viewport: VIEWPORT });
  try {
    await login(page);
    await cleanup(page);
  } finally {
    await page.close();
  }
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ viewport: VIEWPORT });
  try {
    await login(page);
    await cleanup(page);
  } finally {
    await page.close();
  }
});

async function addItem(
  page: Page,
  {
    category,
    title,
    area,
    acquired,
  }: { category: "游戏" | "唱片"; title: string; area?: string; acquired?: string },
) {
  await open(page, "/items/new");
  await page.getByRole("radio", { name: category }).click();
  await page.getByLabel("标题", { exact: true }).fill(title);
  // 点一下标题栏，让联想列表收起来
  await page.getByRole("heading", { name: "录入藏品" }).click();
  if (category === "唱片") {
    await page.getByLabel("艺术家").fill("某人");
    await page.getByLabel("媒体格式").selectOption("cd");
  } else {
    await page.getByRole("button", { name: "平台", exact: true }).click();
    await page.locator("[data-slot=command-item]").filter({ hasText: /^Switch$/ }).click();
    await page.keyboard.press("Escape");
  }
  // 入手日期是从面板上选的
  if (acquired) await pickDate(page, "入手日期", acquired);
  // 展示区是选填的，收在“更多信息”里
  if (area) {
    await openDetails(page);
    await page.getByLabel("展示区").selectOption({ label: area });
  }
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/);
}

async function createArea(page: Page, name: string, fillCategory?: string) {
  await page.getByRole("button", { name: "新建展示区" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("名字").fill(name);
  if (fillCategory) {
    await dialog.getByLabel("顺便放进一些藏品").selectOption(fillCategory);
  }
  await dialog.getByRole("button", { name: "新建" }).click();
  await expect(dialog).toBeHidden();
}

// 等拖动真正开始：原来位置上的卡片会变淡。
async function waitForDragStart(page: Page, title: string) {
  const dragged = page
    .locator("li.opacity-30")
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });
  await expect.poll(() => dragged.count(), { timeout: 5000 }).toBeGreaterThan(0);
}

// 用鼠标把一张卡片拖到另一张卡片的位置上，或者拖到某个区里。
async function dragCard(
  page: Page,
  fromTitle: string,
  destination: { title: string } | { area: string },
) {
  const handle = cardOf(page, fromTitle).getByRole("button", { name: "拖动调整顺序" });
  const target =
    "title" in destination
      ? cardOf(page, destination.title).getByRole("link").first()
      : section(page, destination.area).getByText("把别的区的卡片拖到这里").first();
  await handle.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  await expect(handle).toBeInViewport();
  await expect(target).toBeInViewport();

  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("找不到拖动的起点或终点");

  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  // 先挪一小段，告诉拖动库这确实是在拖
  await page.mouse.move(startX + 14, startY + 14, { steps: 4 });
  await waitForDragStart(page, fromTitle);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
}

// 用真实的触摸事件拖动：按下、移动、抬起。
async function touchDrag(page: Page, fromTitle: string, toTitle: string) {
  const handle = cardOf(page, fromTitle).getByRole("button", { name: "拖动调整顺序" });
  const target = cardOf(page, toTitle).getByRole("link").first();
  await handle.scrollIntoViewIfNeeded();
  await expect(handle).toBeInViewport();
  await expect(target).toBeInViewport();
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("找不到拖动的起点或终点");

  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  const endX = to.x + to.width / 2;
  const endY = to.y + to.height / 2;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: startX, y: startY }],
    });
    const steps = 16;
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            x: startX + ((endX - startX) * i) / steps,
            y: startY + ((endY - startY) * i) / steps,
          },
        ],
      });
      await page.waitForTimeout(30);
      if (i === 4) await waitForDragStart(page, fromTitle);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach();
  }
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

test("新建展示区，并把未归类里的某个类别放进去", async ({ page }) => {
  await addItem(page, { category: "唱片", title: ALBUM(1) });
  await addItem(page, { category: "唱片", title: ALBUM(2) });
  await addItem(page, { category: "游戏", title: GAME(1) });

  await open(page, "/");
  await expectSignedIn(page);
  // 还没有展示区时和以前的列表一样，没有“未归类”的标题
  await expect(section(page, "未归类")).toHaveCount(0);
  await expect(page.getByRole("link", { name: ALBUM(1), exact: true })).toBeVisible();

  await createArea(page, AREA, "music");

  const records = section(page, AREA);
  await expect(records).toBeVisible();
  // 标题上的数量和卡片数一致
  const filled = await titlesIn(records);
  expect(filled.length).toBeGreaterThan(1);
  await expect(records.getByRole("heading")).toContainText(`${filled.length} 件`);
  // 这次运行的两张唱片都在，最近录入的在前
  expect(own(filled)).toEqual([ALBUM(2), ALBUM(1)]);
  // 别的类别留在未归类
  expect(own(await titlesIn(section(page, "未归类")))).toEqual([GAME(1)]);

  // 点区名能跳到那个区：地址带上锚点，目标区出现在窗口里
  await page.getByRole("navigation", { name: "展示区" }).getByRole("link", { name: AREA }).click();
  const areaId = (await section(page, AREA).getAttribute("id")) ?? "";
  expect(areaId).toMatch(/^area-[0-9a-f-]{36}$/);
  await expect(page).toHaveURL(new RegExp(`#${areaId}$`));
  await expect(section(page, AREA).getByRole("heading")).toBeInViewport();
});

test("录入时可以选展示区，详情页显示区名", async ({ page }) => {
  await addItem(page, { category: "游戏", title: GAME(2), area: AREA });
  // 保存后跳到的详情页上有区名，点它回到首页的那个区
  await expect(page.getByRole("link", { name: AREA })).toHaveAttribute(
    "href",
    /^\/#area-[0-9a-f-]{36}$/,
  );

  await open(page, "/");
  // 新放进来的排在区的最后
  expect(own(await titlesIn(section(page, AREA)))).toEqual([ALBUM(2), ALBUM(1), GAME(2)]);
});

test("整理模式下拖动卡片调整顺序，刷新后保持", async ({ page }) => {
  await open(page, "/");
  await page.getByRole("button", { name: "整理", exact: true }).click();

  // 把“专辑 1”拖到“专辑 2”的位置上，它就排到了前面
  await dragCard(page, ALBUM(1), { title: ALBUM(2) });
  await expect
    .poll(async () => own(await titlesIn(section(page, AREA))))
    .toEqual([ALBUM(1), ALBUM(2), GAME(2)]);

  await page.getByRole("button", { name: "完成整理" }).click();
  await expect(page.getByRole("button", { name: "整理", exact: true })).toBeVisible();

  // 顺序是存下来的，刷新之后还在
  await open(page, "/");
  await expect(section(page, AREA)).toBeVisible();
  expect(own(await titlesIn(section(page, AREA)))).toEqual([ALBUM(1), ALBUM(2), GAME(2)]);
});

test("整理模式下把卡片拖到别的区", async ({ page }) => {
  await open(page, "/");
  await createArea(page, SHELF);
  await expect(section(page, SHELF).getByText("这个区还是空的")).toBeVisible();

  await page.getByRole("button", { name: "整理", exact: true }).click();
  // 从未归类拖到空的“游戏架”上
  await dragCard(page, GAME(1), { area: SHELF });
  await expect.poll(() => titlesIn(section(page, SHELF))).toEqual([GAME(1)]);
  await expect.poll(async () => own(await titlesIn(section(page, "未归类")))).toEqual([]);

  // 再从唱片区拖一张到游戏架已有的卡片上
  await dragCard(page, ALBUM(2), { title: GAME(1) });
  await expect.poll(() => titlesIn(section(page, SHELF))).toEqual([GAME(1), ALBUM(2)]);

  await page.getByRole("button", { name: "完成整理" }).click();
  await open(page, "/");
  expect(await titlesIn(section(page, SHELF))).toEqual([GAME(1), ALBUM(2)]);
  expect(own(await titlesIn(section(page, AREA)))).toEqual([ALBUM(1), GAME(2)]);
});

test("手机上用“移到…”归类", async ({ page }) => {
  const { phone, mobile } = await openOnPhone(page);
  try {
    await open(mobile, "/");
    await mobile.getByRole("button", { name: "整理", exact: true }).tap();

    const shelf = section(mobile, SHELF);
    const album = cardOf(mobile, ALBUM(1));
    await album.scrollIntoViewIfNeeded();
    await album.getByRole("combobox", { name: "移到…" }).selectOption({ label: `移到「${SHELF}」` });
    await expect
      .poll(() => titlesIn(shelf))
      .toEqual([GAME(1), ALBUM(2), ALBUM(1)]);

    // “本区最后”和“移到未归类”
    await cardOf(mobile, GAME(1)).getByRole("combobox", { name: "移到…" }).selectOption("end");
    await expect.poll(() => titlesIn(shelf)).toEqual([ALBUM(2), ALBUM(1), GAME(1)]);
    await cardOf(mobile, GAME(1))
      .getByRole("combobox", { name: "移到…" })
      .selectOption("unassigned");
    await expect.poll(() => titlesIn(shelf)).toEqual([ALBUM(2), ALBUM(1)]);

    await mobile.getByRole("button", { name: "完成整理" }).tap();
    await open(mobile, "/");
    await expect(section(mobile, SHELF)).toBeVisible();
    expect(await titlesIn(section(mobile, SHELF))).toEqual([ALBUM(2), ALBUM(1)]);
    expect(own(await titlesIn(section(mobile, "未归类")))).toEqual([GAME(1)]);
  } finally {
    await phone.close();
  }
});

test("手机上用手指拖动也能排序", async ({ page }) => {
  const { phone, mobile } = await openOnPhone(page);
  try {
    await open(mobile, "/");
    await mobile.getByRole("button", { name: "整理", exact: true }).tap();

    // 游戏架里“专辑 2”在“专辑 1”前面。按住“专辑 2”的手柄，拖到“专辑 1”上
    await touchDrag(mobile, ALBUM(2), ALBUM(1));
    await expect
      .poll(() => titlesIn(section(mobile, SHELF)))
      .toEqual([ALBUM(1), ALBUM(2)]);

    await mobile.getByRole("button", { name: "完成整理" }).tap();
    await open(mobile, "/");
    await expect(section(mobile, SHELF)).toBeVisible();
    expect(await titlesIn(section(mobile, SHELF))).toEqual([ALBUM(1), ALBUM(2)]);
  } finally {
    await phone.close();
  }
});

test("重命名、上下调整顺序、删除展示区", async ({ page }) => {
  await open(page, "/");
  await expect(section(page, AREA)).toBeVisible();
  // 建得早的区在上面
  const before = await Promise.all([
    section(page, AREA).boundingBox(),
    section(page, SHELF).boundingBox(),
  ]);
  expect(before[0]!.y).toBeLessThan(before[1]!.y);

  await page.getByRole("button", { name: "整理", exact: true }).click();

  // 重命名
  await section(page, AREA).getByRole("button", { name: "重命名" }).click();
  const rename = page.getByRole("dialog");
  await rename.getByLabel("名字").fill(AREA_RENAMED);
  await rename.getByRole("button", { name: "保存" }).click();
  await expect(rename).toBeHidden();
  const renamed = section(page, AREA_RENAMED);
  await expect(renamed.getByRole("heading")).toContainText(
    `${(await titlesIn(renamed)).length} 件`,
  );

  // 名字重复时不让保存
  await renamed.getByRole("button", { name: "重命名" }).click();
  await page.getByRole("dialog").getByLabel("名字").fill(SHELF);
  await page.getByRole("dialog").getByRole("button", { name: "保存" }).click();
  await expect(
    page.getByRole("dialog").getByText("已经有一个叫这个名字的展示区了"),
  ).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

  // 把唱片区往下挪一位，它就到了游戏架的下面
  await renamed.getByRole("button", { name: "下移" }).click();
  await expect(renamed.getByRole("button", { name: "下移" })).toBeDisabled();
  await expect(section(page, SHELF).getByRole("button", { name: "上移" })).toBeDisabled();
  const after = await Promise.all([
    renamed.boundingBox(),
    section(page, SHELF).boundingBox(),
  ]);
  expect(after[1]!.y).toBeLessThan(after[0]!.y);

  await page.getByRole("button", { name: "完成整理" }).click();
  await open(page, "/");
  await expect(section(page, AREA_RENAMED)).toBeVisible();
  const saved = await Promise.all([
    section(page, AREA_RENAMED).boundingBox(),
    section(page, SHELF).boundingBox(),
  ]);
  expect(saved[1]!.y).toBeLessThan(saved[0]!.y);

  // 删除游戏架，里面的藏品回到未归类
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await section(page, SHELF).getByRole("button", { name: "删除", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("2 件藏品不会被删");
  await confirm.getByRole("button", { name: "删除" }).click();
  await expect(section(page, SHELF)).toHaveCount(0);

  await page.getByRole("button", { name: "完成整理" }).click();
  await open(page, "/");
  await expect(section(page, AREA_RENAMED)).toBeVisible();
  await expect(section(page, SHELF)).toHaveCount(0);
  // 手机上拖动之后，“专辑 1”“专辑 2”在游戏架里；删掉游戏架后它们回到未归类。
  // 未归类按最近录入排序，和它们原来在展示区里的顺序无关。
  expect(own(await titlesIn(section(page, AREA_RENAMED)))).toEqual([GAME(2)]);
  expect(own(await titlesIn(section(page, "未归类")))).toEqual([GAME(1), ALBUM(2), ALBUM(1)]);
});

test("每个展示区可以按最近录入、最近入手或者名称来排，也可以手动排列", async ({ page }) => {
  // 四件藏品。名称按拼音是 红楼梦 < 活着 < 三体，英文排在中文后面；
  // 按字符编码排会是另一回事（一、三、活、红），所以这里能看出排的是不是拼音
  const T = {
    1: `活着 ${run}`,
    2: `三体 ${run}`,
    3: `红楼梦 ${run}`,
    4: `Zelda ${run}`,
  } as const;

  await open(page, "/");
  await createArea(page, SORTED_AREA);
  // 录入的先后是 2、3、1、4；入手的先后是 1（2022）、2（2021）、3（2020），4 没填
  await addItem(page, { category: "唱片", title: T[2], area: SORTED_AREA, acquired: "2021" });
  await addItem(page, { category: "唱片", title: T[3], area: SORTED_AREA, acquired: "2020" });
  await addItem(page, { category: "唱片", title: T[1], area: SORTED_AREA, acquired: "2022" });
  await addItem(page, { category: "唱片", title: T[4], area: SORTED_AREA });

  await open(page, "/");
  const area = section(page, SORTED_AREA);
  const sort = area.getByRole("combobox", { name: `${SORTED_AREA}的排序` });
  const order = async () => titlesIn(area);
  // 默认是手动排列：新放进来的排在区的最后，也就是录入的先后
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
  await open(page, "/");
  await expect(sort).toHaveValue("title");
  expect(await order()).toEqual([T[3], T[1], T[2], T[4]]);

  // 整理的时候，自动排的区里拖动调不了顺序，会说明原因；“移到…”里也没有本区最前、最后
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await expect(area.getByRole("status")).toContainText("这个区按「名称」排");
  await expect(
    cardOf(page, T[1]).getByRole("combobox", { name: "移到…" }).getByRole("option", {
      name: "本区最前",
    }),
  ).toHaveCount(0);

  // 改回手动排列之后就能拖了，顺序还是原来拖出来的那个
  await sort.selectOption("manual");
  await expect(area.getByRole("status")).toHaveCount(0);
  await page.getByRole("button", { name: "完成整理" }).click();
  await open(page, "/");
  await expect(sort).toHaveValue("manual");
  expect(await order()).toEqual([T[2], T[3], T[1], T[4]]);
});

test("搜索和筛选时还是平铺的列表", async ({ page }) => {
  await open(page, `/?q=${run}`);
  await expect(page.getByRole("link", { name: GAME(1), exact: true })).toBeVisible();
  await expect(section(page, AREA_RENAMED)).toHaveCount(0);
  const titles = await page
    .getByRole("main")
    .locator("a[aria-label]")
    .evaluateAll((links) => links.map((link) => link.getAttribute("aria-label")));
  expect(titles).toEqual(
    expect.arrayContaining([ALBUM(1), ALBUM(2), GAME(1), GAME(2)]),
  );
});

test("手机上首页一打开就是藏品，其余的收在面板和菜单里", async ({ page }) => {
  const { phone, mobile } = await openOnPhone(page);
  try {
    await open(mobile, "/");
    // 表头、搜索和筛选、区名栏，往下就是卡片：第一张在屏幕上面三分之一以内
    const first = mobile.locator("main section a[aria-label]").first();
    await expect(first).toBeInViewport();
    expect((await first.boundingBox())!.y).toBeLessThan(844 / 3);
    await expect(mobile.getByRole("navigation", { name: "展示区" })).toBeVisible();

    // 表头只留“录入”一个动作，带上字；换主题和退出登录收在“⋯”里
    await expect(mobile.getByRole("link", { name: "录入" })).toBeVisible();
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

    // 在面板里选了类别，条件跟着走；收起来之后列在搜索框下面
    await sheet.getByRole("combobox", { name: "类别" }).selectOption("music");
    await sheet.getByRole("button", { name: "完成" }).tap();
    await expect(sheet).toBeHidden();
    await expect(mobile.getByRole("button", { name: /^筛选，已选 1 项$/ })).toBeVisible();
    await expect(mobile.getByRole("button", { name: "去掉「唱片」" })).toBeVisible();
    await mobile.getByRole("link", { name: "清除筛选" }).tap();
    await expect(mobile).toHaveURL(/\/$/);
    await expect(mobile.getByRole("navigation", { name: "展示区" })).toBeVisible();

    // 手机上平时只有“整理”，新建展示区在整理模式里；“完成整理”吸在顶上
    await expect(mobile.getByRole("button", { name: "新建展示区" })).toBeHidden();
    await mobile.getByRole("button", { name: "整理", exact: true }).tap();
    await expect(mobile.getByRole("button", { name: "新建展示区" })).toBeVisible();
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
