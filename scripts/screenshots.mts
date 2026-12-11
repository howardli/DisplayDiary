// 把几个主要页面截图保存下来，用来看展示效果。
//
// 用法：npm run screenshots -- http://localhost:3000 "登录邮箱" "登录密码" [输出目录]
// 默认保存到项目下的 screenshots/ 目录（不进仓库）。
// 想看到盒子里有东西，先用 npm run seed:demo -- <地址> "<邮箱>" "<密码>" 放一批示例藏品。
import { mkdirSync } from "node:fs";
import { chromium, type Locator, type Page } from "@playwright/test";

const [base, email, password, outDir = "screenshots"] = process.argv.slice(2);
if (!base || !email || !password) {
  console.error('用法：npm run screenshots -- http://localhost:3000 "登录邮箱" "登录密码" [输出目录]');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

// 等浏览器接管完页面。服务器先送来的那份内容会藏在一个容器里，接管之后才被移除。
const settle = (page: Page) =>
  page.waitForFunction(() => document.querySelectorAll("[id^='S:']").length === 0);

async function login(page: Page): Promise<void> {
  await page.goto(`${base}/login`);
  await settle(page);
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  // 等表头的“小物盒”出现（登录后回到了应用里）。不用“退出登录”判断：手机上它收在“⋯”菜单里，不在明面上
  await page.getByRole("banner").getByRole("link", { name: "小物盒" }).waitFor();
}

// 图片是滚到跟前才加载的，所以先从头滚到底，再等它们都加载完。
// 页面开了平滑滚动，这里一律直接跳，不然每一步都在等动画。
// 藏起来不显示的图（比如手机上盒子里露出的第三张封面）浏览器不会去加载，等不到，所以只等画出来的那些；等太久也先往下走。
async function loadAllImages(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const jump = (y: number) => window.scrollTo({ top: y, left: 0, behavior: "instant" });
    for (let y = 0; y <= document.documentElement.scrollHeight; y += 400) {
      jump(y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    jump(0);
    await Promise.all(
      [...document.images]
        .filter((img) => !img.complete && img.getClientRects().length > 0)
        .map(
          (img) =>
            new Promise((resolve) => {
              img.onload = img.onerror = resolve;
              setTimeout(resolve, 15000);
            }),
        ),
    );
  });
}

// 等某个元素真正出现。networkidle 之后偶尔还有一步接管要等。
async function expectVisible(locator: Locator) {
  await locator.first().waitFor({ state: "visible", timeout: 30000 });
}

// 弹窗、菜单和它们后面的遮罩是淡入出来的，等动画播完再截
async function settleAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === "running" &&
          animation.effect?.getTiming().iterations !== Infinity,
      );
    await Promise.all(finite.map((animation) => animation.finished));
  });
}

// 等占位块换成真正的内容。页内跳转之后上一个页面还会藏在文档里，所以只等看得见的那个。
const waitForContent = (page: Page) =>
  page
    .locator("main:not([aria-busy]) h1")
    .filter({ visible: true })
    .first()
    .waitFor({ state: "visible", timeout: 30000 });

// 打开一个地址，等真正的内容出来
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${base}${path}`);
  await settle(page);
  await waitForContent(page);
}

// 首页上的盒子。每格是一个链接，读出来是“盒子名，几件”
const boxLinks = (page: Page): Locator =>
  page.getByRole("main").getByRole("link", { name: /，(\d+ 件|还是空的)$/ });

// 盒子页面的地址是 /boxes/编号，表单的网址上要的是编号
const boxIdOf = (boxPath: string) => boxPath.split("/").pop() ?? "";

// 盒子里第一张带图的卡片的地址
const firstImageCardPath = async (page: Page): Promise<string | null> => {
  const firstCard = page
    .getByRole("main")
    .getByRole("link")
    .filter({ has: page.locator("img") })
    .first();
  return firstCard.getAttribute("href");
};

// 进到首页上第一个里面有带图藏品的盒子，返回它的地址。一个都没有时返回 null
async function openFirstBoxWithImages(page: Page): Promise<string | null> {
  await open(page, "/");
  const links = boxLinks(page);
  for (let index = 0; index < (await links.count()); index++) {
    const path = await links.nth(index).getAttribute("href");
    if (path === null) continue;
    await open(page, path);
    if ((await firstImageCardPath(page)) !== null) return path;
    await open(page, "/");
  }
  return null;
}

/**
 * 录入表单里选中了一样东西以后的样子：这是录一件东西最常走的路，从添加页搜到、点一下，剩下的资料都是现成的。
 * 用 title 在添加页的搜索框里搜（它跨着所有类别找），点联想里搜到的那一行，就带着它进了表单；
 * 它有好几个版本时挑排在最前的那一个。
 * 搜不到（只有自己录的、没挂作品的东西）时什么都不做，交回 false。
 */
async function pickInForm(page: Page, boxId: string, title: string): Promise<boolean> {
  await open(page, `/add?box=${boxId}`);
  // 等浏览器接管完再打字：接管之前打进去了，表单不知道，联想不会出来
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "搜索" }).fill(title);
  const row = page
    .getByRole("option")
    .filter({ hasNotText: /新建|加一个自己的版本|豆瓣/ })
    .first();
  if (!(await row.waitFor({ state: "visible", timeout: 8000 }).then(() => true, () => false))) {
    return false;
  }
  await row.click();
  await page.waitForURL(/\/items\/new\?/);
  await settle(page);
  await waitForContent(page);
  // 有好几个版本的要挑。挑版本的那一片是进了表单才出来的，等它出来再认；只有一个版本的没有这一片
  await page
    .locator('[role="group"][aria-label="版本"], [data-slot="version-line"]')
    .first()
    .waitFor({ state: "visible", timeout: 15000 });
  const chooser = page.getByRole("group", { name: "版本" });
  if (await chooser.isVisible()) await chooser.getByRole("button").first().click();
  // 作品卡和下面几样是淡进来的，等动画播完再截
  await settleAnimations(page);
  return true;
}

async function shoot(page: Page, name: string): Promise<void> {
  await loadAllImages(page);
  await page.screenshot({ path: `${outDir}/${name}.png`, fullPage: true });
  console.log(`已保存 ${name}.png`);
}

const browser = await chromium.launch();
try {
  // ---------- 桌面 ----------
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "dark",
  });
  const page = await desktop.newPage();
  page.setDefaultTimeout(30_000);
  await login(page);

  // 首页：一格格盒子，最后是“新建盒子”
  await open(page, "/");
  await shoot(page, "desktop-boxes-dark");

  await open(page, "/shelf");
  await shoot(page, "desktop-shelf-dark");

  const boxPath = await openFirstBoxWithImages(page);
  // 盒子里第一张带图的卡片的详情页：等会儿在表单里搜它的标题
  let firstDetailPath: string | null = null;
  if (boxPath) {
    // 点开一个盒子：里面东西的列表
    await shoot(page, "desktop-box-dark");

    // 同一个盒子换成陈列架
    await open(page, `${boxPath}?view=shelf`);
    await shoot(page, "desktop-box-shelf-dark");

    // 盒子里的整理模式：整张卡片能拖着排顺序，下面带“移到…”
    await open(page, boxPath);
    await page.getByRole("button", { name: "整理", exact: true }).click();
    await expectVisible(page.getByRole("combobox", { name: "移到…" }).first());
    await shoot(page, "desktop-box-arrange-dark");
    await page.getByRole("button", { name: "完成整理" }).click();
    await expectVisible(page.getByRole("button", { name: "整理", exact: true }));

    // 打开第一张带图的卡片看详情
    await open(page, boxPath);
    const detailPath = await firstImageCardPath(page);
    // 直接打开详情页的网址。在页面里点过去的话，内容是后送到的，容易截到占位块。
    if (!detailPath) throw new Error(`盒子 ${boxPath} 里找不到带图的藏品`);
    await open(page, detailPath);
    await shoot(page, "desktop-detail-dark");
    firstDetailPath = detailPath;
  } else {
    console.log("没有里面带图的盒子，跳过盒子页和详情页");
  }

  // 录入只能在盒子里进行：添加页和表单的网址上都带着盒子。没有盒子就跳过（它们会把人送回首页）
  if (boxPath) {
    // 盒子里的添加页：录入的起点，标题下写着录到哪个盒子
    await open(page, `/add?box=${boxIdOf(boxPath)}`);
    await shoot(page, "desktop-add-dark");

    await open(page, `/items/new?box=${boxIdOf(boxPath)}`);
    await shoot(page, "desktop-form-dark");

    // 从目录里搜到、选中了一样东西之后的表单：一张作品卡，下面是照片和备注
    if (firstDetailPath) {
      await open(page, firstDetailPath);
      const title = (await page.locator("main h1").filter({ visible: true }).first().innerText()).trim();
      if (await pickInForm(page, boxIdOf(boxPath), title)) {
        await shoot(page, "desktop-form-picked-dark");
      } else {
        console.log(`联想里找不到“${title}”，跳过选中以后的表单`);
      }
    }
  } else {
    console.log("没有盒子，跳过表单");
  }

  // 首页的整理模式：盒子可以拖着排先后，下面有上移、下移、重命名、删除
  await open(page, "/");
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await expectVisible(page.locator('main [aria-roledescription="sortable"]').first());
  await shoot(page, "desktop-boxes-arrange-dark");
  await page.getByRole("button", { name: "完成整理" }).click();

  // 新建盒子的弹窗
  await page.getByRole("button", { name: "新建盒子" }).click();
  await expectVisible(page.getByRole("dialog"));
  await settleAnimations(page);
  await page.screenshot({ path: `${outDir}/desktop-new-box-dialog.png` });
  console.log("已保存 desktop-new-box-dialog.png");
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

  await page.getByRole("button", { name: "切换深色和浅色" }).click();
  await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
  await shoot(page, "desktop-boxes-light");

  await open(page, "/shelf");
  await shoot(page, "desktop-shelf-light");
  await desktop.close();

  // ---------- 手机 ----------
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
  });
  const phone = await mobile.newPage();
  phone.setDefaultTimeout(30_000);
  await login(phone);

  await open(phone, "/");
  await shoot(phone, "mobile-boxes");

  // 手机上类别、排序这些收在筛选面板里，它贴着屏幕底边弹出来
  await phone.getByRole("button", { name: /^筛选/ }).tap();
  await expectVisible(phone.getByRole("dialog", { name: "筛选" }));
  await settleAnimations(phone);
  await phone.screenshot({ path: `${outDir}/mobile-filter-sheet.png` });
  console.log("已保存 mobile-filter-sheet.png");
  await phone.getByRole("dialog").getByRole("button", { name: "完成" }).tap();

  // 换主题和退出登录收在表头的“⋯”里
  await phone.getByRole("button", { name: "更多" }).tap();
  await expectVisible(phone.getByRole("menu"));
  await settleAnimations(phone);
  await phone.screenshot({ path: `${outDir}/mobile-more-menu.png` });
  console.log("已保存 mobile-more-menu.png");
  await phone.keyboard.press("Escape");

  await open(phone, "/shelf");
  await shoot(phone, "mobile-shelf");

  await open(phone, "/");
  await phone.getByRole("button", { name: "整理", exact: true }).tap();
  await expectVisible(phone.locator('main [aria-roledescription="sortable"]').first());
  await shoot(phone, "mobile-boxes-arrange");
  await phone.getByRole("button", { name: "完成整理" }).tap();

  if (boxPath) {
    await open(phone, boxPath);
    await shoot(phone, "mobile-box");

    await phone.getByRole("button", { name: "整理", exact: true }).tap();
    await expectVisible(phone.getByRole("combobox", { name: "移到…" }).first());
    await shoot(phone, "mobile-box-arrange");
    await phone.getByRole("button", { name: "完成整理" }).tap();

    await open(phone, boxPath);
    const detailPath = await firstImageCardPath(phone);
    if (!detailPath) throw new Error(`盒子 ${boxPath} 里找不到带图的藏品`);
    await open(phone, detailPath);
    await shoot(phone, "mobile-detail");
  }

  if (boxPath) {
    await open(phone, `/add?box=${boxIdOf(boxPath)}`);
    await shoot(phone, "mobile-add");

    await open(phone, `/items/new?box=${boxIdOf(boxPath)}`);
    await shoot(phone, "mobile-form");

    if (firstDetailPath) {
      await open(phone, firstDetailPath);
      const title = (await phone.locator("main h1").filter({ visible: true }).first().innerText()).trim();
      if (await pickInForm(phone, boxIdOf(boxPath), title)) await shoot(phone, "mobile-form-picked");
    }
  } else {
    console.log("没有盒子，跳过表单（手机）");
  }
  await mobile.close();
} finally {
  await browser.close();
}
