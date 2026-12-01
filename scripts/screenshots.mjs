// 把几个主要页面截图保存下来，用来看展示效果。
//
// 用法：npm run screenshots -- http://localhost:3000 "登录密码" [输出目录]
// 默认保存到项目下的 screenshots/ 目录（不进仓库）。
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const [base, password, outDir = "screenshots"] = process.argv.slice(2);
if (!base || !password) {
  console.error('用法：npm run screenshots -- http://localhost:3000 "登录密码" [输出目录]');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

// 等浏览器接管完页面。服务器先送来的那份内容会藏在一个容器里，接管之后才被移除。
const settle = (page) =>
  page.waitForFunction(() => document.querySelectorAll("[id^='S:']").length === 0);

async function login(page) {
  await page.goto(`${base}/login`);
  await settle(page);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  // 等表头的“录入”出现。不用“退出登录”判断：手机上它收在“⋯”菜单里，不在明面上
  await page.getByRole("link", { name: "录入" }).waitFor();
}

// 图片是滚到跟前才加载的，所以先从头滚到底，再等它们都加载完。
// 页面开了平滑滚动，这里一律直接跳，不然每一步都在等动画。
async function loadAllImages(page) {
  await page.evaluate(async () => {
    const jump = (y) => window.scrollTo({ top: y, left: 0, behavior: "instant" });
    for (let y = 0; y <= document.documentElement.scrollHeight; y += 400) {
      jump(y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    jump(0);
    await Promise.all(
      [...document.images]
        .filter((img) => !img.complete)
        .map((img) => new Promise((resolve) => (img.onload = img.onerror = resolve))),
    );
  });
}

// 等某个元素真正出现。networkidle 之后偶尔还有一步接管要等。
async function expectVisible(page, locator) {
  await locator.first().waitFor({ state: "visible", timeout: 30000 });
}

// 弹窗、菜单和它们后面的遮罩是淡入出来的，等动画播完再截
async function settleAnimations(page) {
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === "running" &&
          animation.effect.getTiming().iterations !== Infinity,
      );
    await Promise.all(finite.map((animation) => animation.finished));
  });
}

// 等占位块换成真正的内容。页内跳转之后上一个页面还会藏在文档里，所以只等看得见的那个。
const waitForContent = (page) =>
  page
    .locator("main:not([aria-busy]) h1")
    .filter({ visible: true })
    .first()
    .waitFor({ state: "visible", timeout: 30000 });

async function shoot(page, name) {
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

  await page.goto(`${base}/`);
  await settle(page);
  await shoot(page, "desktop-grid-dark");

  await page.goto(`${base}/shelf`);
  await settle(page);
  await shoot(page, "desktop-shelf-dark");

  // 打开第一张带图的卡片看详情
  await page.goto(`${base}/`);
  await settle(page);
  const firstCard = page.getByRole("link").filter({ has: page.locator("img") }).first();
  const detailPath = await firstCard.getAttribute("href");
  // 直接打开详情页的网址。在页面里点过去的话，内容是后送到的，容易截到占位块。
  await page.goto(`${base}${detailPath}`);
  await settle(page);
  await waitForContent(page);
  await shoot(page, "desktop-detail-dark");
  const detailUrl = page.url();

  await page.goto(`${base}/items/new`);
  await settle(page);
  await shoot(page, "desktop-form-dark");

  // 整理模式：卡片带拖动手柄和“移到…”，区名旁有管理按钮
  await page.goto(`${base}/`);
  await settle(page);
  await page.getByRole("button", { name: "整理", exact: true }).click();
  await expectVisible(page, page.getByRole("button", { name: "拖动调整顺序" }).first());
  await shoot(page, "desktop-arrange-dark");
  await page.getByRole("button", { name: "完成整理" }).click();

  // 新建展示区的弹窗
  await page.getByRole("button", { name: "新建展示区" }).click();
  await expectVisible(page, page.getByRole("dialog"));
  await settleAnimations(page);
  await page.screenshot({ path: `${outDir}/desktop-new-area-dialog.png` });
  console.log("已保存 desktop-new-area-dialog.png");
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();

  await page.goto(`${base}/`);
  await settle(page);
  await page.getByRole("button", { name: "切换深色和浅色" }).click();
  await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
  await shoot(page, "desktop-grid-light");

  await page.goto(`${base}/shelf`);
  await settle(page);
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

  await phone.goto(`${base}/`);
  await settle(phone);
  await shoot(phone, "mobile-grid");

  // 手机上类别、排序这些收在筛选面板里，它贴着屏幕底边弹出来
  await phone.getByRole("button", { name: /^筛选/ }).tap();
  await expectVisible(phone, phone.getByRole("dialog", { name: "筛选" }));
  await settleAnimations(phone);
  await phone.screenshot({ path: `${outDir}/mobile-filter-sheet.png` });
  console.log("已保存 mobile-filter-sheet.png");
  await phone.getByRole("dialog").getByRole("button", { name: "完成" }).tap();

  // 换主题和退出登录收在表头的“⋯”里
  await phone.getByRole("button", { name: "更多" }).tap();
  await expectVisible(phone, phone.getByRole("menu"));
  await settleAnimations(phone);
  await phone.screenshot({ path: `${outDir}/mobile-more-menu.png` });
  console.log("已保存 mobile-more-menu.png");
  await phone.keyboard.press("Escape");

  await phone.goto(`${base}/shelf`);
  await settle(phone);
  await shoot(phone, "mobile-shelf");

  await phone.goto(`${base}/`);
  await settle(phone);
  await phone.getByRole("button", { name: "整理", exact: true }).tap();
  await expectVisible(phone, phone.getByRole("button", { name: "拖动调整顺序" }).first());
  await shoot(phone, "mobile-arrange");

  await phone.goto(detailUrl);
  await settle(phone);
  await waitForContent(phone);
  await shoot(phone, "mobile-detail");

  await phone.goto(`${base}/items/new`);
  await settle(phone);
  await shoot(phone, "mobile-form");
  await mobile.close();
} finally {
  await browser.close();
}
