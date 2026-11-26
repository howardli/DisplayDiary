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
  await page.getByRole("button", { name: "退出登录" }).waitFor();
}

// 图片是滚到跟前才加载的，所以先从头滚到底，再等它们都加载完。
async function loadAllImages(page) {
  await page.evaluate(async () => {
    for (let y = 0; y <= document.documentElement.scrollHeight; y += 400) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo(0, 0);
    await Promise.all(
      [...document.images]
        .filter((img) => !img.complete)
        .map((img) => new Promise((resolve) => (img.onload = img.onerror = resolve))),
    );
  });
}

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
  await page.getByRole("link").filter({ has: page.locator("img") }).first().click();
  await settle(page);
  await shoot(page, "desktop-detail-dark");
  const detailUrl = page.url();

  await page.goto(`${base}/items/new`);
  await settle(page);
  await shoot(page, "desktop-form-dark");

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

  await phone.goto(`${base}/shelf`);
  await settle(phone);
  await shoot(phone, "mobile-shelf");

  await phone.goto(detailUrl);
  await settle(phone);
  await shoot(phone, "mobile-detail");

  await phone.goto(`${base}/items/new`);
  await settle(phone);
  await shoot(phone, "mobile-form");
  await mobile.close();
} finally {
  await browser.close();
}
