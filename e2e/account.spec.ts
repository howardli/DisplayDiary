import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_BASE_URL } from "../playwright.config";
import { createBox, expectSignedIn, expectSignedOut, login, logout, open, randomIp, reportIp } from "./helpers";
import { photo } from "./images";
import { linkIn, lastMailTo, mailsTo } from "./mail";

// 帐号的几条路：注册、找回密码、改密码、退出所有设备，还有挡穷举的限流和两个人之间的隔离。
// 这个文件自己管登录，不用那个自动登录的夹具。

// 每次运行用不一样的邮箱，反复跑也不会和上次的数据混在一起
const run = Date.now().toString(36);
const emailOf = (name: string) => `${name}-${run}@example.com`;
const PASSWORD = "a-quiet-pine-42";
const WRONG_PASSWORD = "definitely-wrong-password";
// 换一个人登录时看表头：邮箱显示在页眉里
const header = (page: Page) => page.getByRole("banner");

test.beforeEach(async ({ page }) => {
  await reportIp(page, randomIp());
});

/** 走一遍注册：填邮箱，收信，打开信里的链接，设密码。设好就算登录了。 */
async function signUp(page: Page, email: string): Promise<void> {
  await open(page, "/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "注册" }).click();
  await open(page, linkIn(await lastMailTo(email)));
  await fillNewPassword(page, PASSWORD);
  await page.getByRole("button", { name: "保存并登录" }).click();
  await expectSignedIn(page);
}

async function fillNewPassword(page: Page, password: string): Promise<void> {
  await page.getByLabel("新密码").fill(password);
  await page.getByLabel("确认密码").fill(password);
}

/** 另开一个浏览器上下文，当作另一台设备。交回它上面的页面，用完要关掉（见 otherDevice）。 */
async function anotherDevice(browser: Browser, email: string, password = PASSWORD) {
  const context = await browser.newContext({ baseURL: E2E_BASE_URL });
  const page = await context.newPage();
  await login(page, email, password);
  return { context, page };
}

test("注册：填邮箱，点邮件里的链接设密码，设好就登录了", async ({ page }) => {
  const email = emailOf("signup");

  await open(page, "/register");
  // 没设邀请码，就没有邀请码这一栏
  await expect(page.getByLabel("邀请码")).toHaveCount(0);
  // 大写、首尾带空格也能注册：邮箱不分大小写
  await page.getByLabel("邮箱").fill(`  ${email.toUpperCase()} `);
  await page.getByRole("button", { name: "注册" }).click();

  await expect(page.getByText("我们已经发了一封邮件")).toBeVisible();
  const mail = await lastMailTo(email);
  expect(mail.subject).toContain("设置你的小物盒密码");
  expect(linkIn(mail)).toContain("/set-password?token=");

  await open(page, linkIn(mail));
  await fillNewPassword(page, PASSWORD);
  await page.getByRole("button", { name: "保存并登录" }).click();

  await expectSignedIn(page);
  await expect(page).toHaveURL(/\/$/);
  // 表头上写着现在登录的是谁
  await expect(header(page).getByText(email)).toBeVisible();

  // 退出之后能用这个邮箱和密码登录
  await logout(page);
  await login(page, email, PASSWORD);
});

test("两遍密码写得不一样就不交给服务器", async ({ page }) => {
  const email = emailOf("mismatch");
  await open(page, "/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "注册" }).click();
  await open(page, linkIn(await lastMailTo(email)));

  await page.getByLabel("新密码").fill(PASSWORD);
  await page.getByLabel("确认密码").fill(`${PASSWORD}-else`);
  await page.getByRole("button", { name: "保存并登录" }).click();
  await expect(page.getByText("两次输入的密码不一样")).toBeVisible();
  await expect(page).toHaveURL(/\/set-password/);

  // 改成一样的就能存了，链接还有效
  await fillNewPassword(page, PASSWORD);
  await page.getByRole("button", { name: "保存并登录" }).click();
  await expectSignedIn(page);
});

test("已经能登录的邮箱再来注册：页面一样，收到的信里不带设密码的链接", async ({ page }) => {
  const email = emailOf("twice");
  await signUp(page, email);
  await logout(page);

  await open(page, "/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "注册" }).click();

  await expect(page.getByText("我们已经发了一封邮件")).toBeVisible();
  const mail = await lastMailTo(email);
  expect(mail.subject).toContain("已经注册过");
  expect(mail.text).not.toContain("set-password");
});

test("没注册的邮箱申请找回密码：页面一样，但不发信", async ({ page }) => {
  const email = emailOf("nobody");

  await open(page, "/forgot-password");
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "发送邮件" }).click();

  await expect(page.getByText("我们已经发了重设密码的邮件")).toBeVisible();
  // 页面显示“已发出”的时候服务器已经处理完了：真发了信，文件早写出来了
  expect(await mailsTo(email)).toEqual([]);
});

test("邮件里的链接只能用一次", async ({ page }) => {
  const email = emailOf("once");
  await open(page, "/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "注册" }).click();
  const link = linkIn(await lastMailTo(email));

  await open(page, link);
  await fillNewPassword(page, PASSWORD);
  await page.getByRole("button", { name: "保存并登录" }).click();
  await expectSignedIn(page);
  await logout(page);

  // 同一个链接再点一次
  await open(page, link);
  await fillNewPassword(page, "another-quiet-pine");
  await page.getByRole("button", { name: "保存并登录" }).click();

  await expect(page.getByText("这个链接用不了", { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/set-password/);
  // 密码没有被改掉
  await login(page, email, PASSWORD);
});

test("找回密码：重设之后用新密码登录，别的设备上的登录作废", async ({ page, browser }) => {
  const email = emailOf("reset");
  await signUp(page, email);
  const other = await anotherDevice(browser, email);

  await open(page, "/forgot-password");
  await page.getByLabel("邮箱").fill(email);
  await page.getByRole("button", { name: "发送邮件" }).click();
  await expect(page.getByText("我们已经发了重设密码的邮件")).toBeVisible();

  await open(page, linkIn(await lastMailTo(email)));
  await fillNewPassword(page, "a-brand-new-pine");
  await page.getByRole("button", { name: "保存并登录" }).click();
  await expectSignedIn(page);

  // 另一台设备上原来登录着，现在进不去了
  await open(other.page, "/");
  await expectSignedOut(other.page);
  // 邮箱里收到一封“密码改过了”的信
  const notice = await lastMailTo(email);
  expect(notice.subject).toContain("密码改过了");
  await other.context.close();

  // 旧密码不能用了
  await logout(page);
  await open(page, "/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page.getByText("邮箱或密码不对")).toBeVisible();

  await page.getByLabel("密码").fill("a-brand-new-pine");
  await page.getByRole("button", { name: "登录" }).click();
  await expectSignedIn(page);
});

test("同一个邮箱连着输错五次就被拦下，密码对了也要等", async ({ page }) => {
  const email = emailOf("locked");
  await signUp(page, email);
  await logout(page);

  for (let attempt = 1; attempt <= 5; attempt++) {
    // 每次重新打开登录页：报错的那句话前后两次是一样的，不重开就分不清是这一次报的还是上一次的
    await open(page, "/login");
    await page.getByLabel("邮箱").fill(email);
    await page.getByLabel("密码").fill(WRONG_PASSWORD);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page.getByText("邮箱或密码不对")).toBeVisible();
  }

  // 第六次密码是对的，也先不让试
  await open(page, "/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page.getByText("试得太频繁了", { exact: false })).toBeVisible();
  await expectSignedOut(page);

  // 别的邮箱不受影响
  await login(page);
});

test("同一个来源试太多次也会被拦下，换一个来源就没事", async ({ page }) => {
  test.setTimeout(150_000);
  const ip = randomIp();
  await reportIp(page, ip);
  await open(page, "/login");
  const submit = page.getByRole("button", { name: "登录" });

  // 每次换一个邮箱：只试出“按来源”的那一条，不碰按邮箱记的
  for (let attempt = 1; attempt <= 30; attempt++) {
    await page.getByLabel("邮箱").fill(`ip-${attempt}-${run}@example.com`);
    await page.getByLabel("密码").fill(WRONG_PASSWORD);
    await submit.click();
    // 提交期间按钮是灰的，等它回来才知道这一下处理完了
    await expect(submit).toBeEnabled();
  }
  await expect(page.getByText("邮箱或密码不对")).toBeVisible();

  // 第三十一次
  await page.getByLabel("邮箱").fill(`ip-31-${run}@example.com`);
  await page.getByLabel("密码").fill(WRONG_PASSWORD);
  await submit.click();
  await expect(page.getByText("试得太频繁了", { exact: false })).toBeVisible();

  // 换一个来源地址，正常登录
  await login(page);
});

test("两个人各看各的：盒子、藏品、图片，还有换了人之后看过的页面", async ({ page, browser }) => {
  const alice = emailOf("alice");
  const bob = emailOf("bob");

  // 甲：建一个盒子，传一张照片
  await signUp(page, alice);
  const box = await createBox(page, "甲的盒子");
  const uploaded = await page.request.post("/api/upload", {
    multipart: { file: { name: "photo.png", mimeType: "image/png", buffer: photo(1).buffer } },
  });
  const mediaId = ((await uploaded.json()) as { id: string }).id;
  expect(mediaId).toMatch(/^[0-9a-f-]{36}$/);
  // 甲看过的两个页面：首页和账号页。邮箱在表头上有一份、账号页上有一份，这里只看账号页正文里的
  const accountBody = page.getByRole("main");
  await open(page, "/account");
  await expect(accountBody.getByText(alice, { exact: true })).toBeVisible();

  // 乙在另一台设备上注册
  const bobContext = await browser.newContext({ baseURL: E2E_BASE_URL });
  const bobPage = await bobContext.newPage();
  await reportIp(bobPage, randomIp());
  await signUp(bobPage, bob);

  await open(bobPage, "/");
  await expect(bobPage.getByRole("link", { name: /^甲的盒子/ })).toHaveCount(0);
  // 直接开甲的盒子：看到的是“没有找到”。页面的外壳是先送出去的，所以状态码还是 200，要看的是页面里有什么
  await bobPage.goto(box);
  await expect(bobPage.getByRole("heading", { name: "没有找到这个页面" })).toBeVisible();
  await expect(bobPage.getByText("甲的盒子")).toHaveCount(0);
  // 拿甲的图片地址也打不开
  expect((await bobPage.request.get(`/media/${mediaId}?size=thumb`)).status()).toBe(404);
  // 甲自己打得开
  expect((await page.request.get(`/media/${mediaId}?size=thumb`)).status()).toBe(200);
  await bobContext.close();

  // 同一个浏览器上换人：甲退出，乙登录。首页是甲刚刚看过的，不能还留着甲的盒子；
  // 再顺着表头走到账号页（也是甲看过的），上面只能是乙的邮箱
  await logout(page);
  await login(page, bob, PASSWORD);
  await expect(page.getByRole("link", { name: /^甲的盒子/ })).toHaveCount(0);
  await expect(header(page).getByText(bob)).toBeVisible();
  await expect(header(page).getByText(alice)).toHaveCount(0);
  await header(page).getByRole("link", { name: bob }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(accountBody.getByText(bob, { exact: true })).toBeVisible();
  // 整页都没有甲的邮箱：表头上和账号页上都不该有
  await expect(page.getByText(alice, { exact: true })).toHaveCount(0);
});

test("改密码：当前密码要填对，改完用新密码登录", async ({ page }) => {
  const email = emailOf("change");
  await signUp(page, email);
  await open(page, "/account");

  await page.getByLabel("当前密码").fill(WRONG_PASSWORD);
  await fillNewPassword(page, "a-new-quiet-pine");
  await page.getByRole("button", { name: "改密码" }).click();
  await expect(page.getByText("当前密码不对")).toBeVisible();

  await page.getByLabel("当前密码").fill(PASSWORD);
  await fillNewPassword(page, "a-new-quiet-pine");
  await page.getByRole("button", { name: "改密码" }).click();
  await expect(page.getByText("密码改好了", { exact: false })).toBeVisible();
  // 邮箱里收到一封通知
  expect((await lastMailTo(email)).subject).toContain("密码改过了");

  await logout(page);
  await login(page, email, "a-new-quiet-pine");
});

test("退出所有设备：别的设备上的登录也立刻没了", async ({ page, browser }) => {
  const email = emailOf("everywhere");
  await signUp(page, email);
  const other = await anotherDevice(browser, email);

  await open(page, "/account");
  await page.getByRole("button", { name: "退出所有设备" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("在所有设备上退出登录？");
  await dialog.getByRole("button", { name: "退出所有设备" }).click();

  await expectSignedOut(page);
  await open(other.page, "/");
  await expectSignedOut(other.page);
  await other.context.close();
});

test("内置类别的隐藏和排序只影响自己的空间，不影响其他人", async ({ page, browser }) => {
  const alice = emailOf("cat-a");
  const bob = emailOf("cat-b");

  await signUp(page, alice);
  const aliceBox = await createBox(page, "甲的书盒");
  const aliceBoxId = aliceBox.replace(/^\/boxes\//, "");
  await open(page, `/items/new?box=${aliceBoxId}`);
  await page.getByRole("button", { name: "管理类别" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "把“书籍”藏起来" }).click();
  await expect(dialog.getByText("已隐藏")).toBeVisible();
  await dialog.getByRole("button", { name: "完成" }).click();
  await expect(page.getByRole("radio", { name: "书籍" })).toHaveCount(0);

  // 另一个用户在自己的空间里依然能正常看到内置的“书籍”类别
  const bobContext = await browser.newContext({ baseURL: E2E_BASE_URL });
  const bobPage = await bobContext.newPage();
  await reportIp(bobPage, randomIp());
  await signUp(bobPage, bob);
  const bobBox = await createBox(bobPage, "乙的书盒");
  const bobBoxId = bobBox.replace(/^\/boxes\//, "");
  await open(bobPage, `/items/new?box=${bobBoxId}`);
  await expect(bobPage.getByRole("radio", { name: "书籍" })).toBeVisible();
  await bobContext.close();
});
