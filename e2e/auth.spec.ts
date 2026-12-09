import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "../playwright.config";
import {
  expectSignedIn,
  expectSignedOut,
  login,
  logout,
  open,
  randomIp,
  sharedBox,
  reportIp,
} from "./helpers";

const WRONG_PASSWORD = "definitely-wrong-password";

// 这个文件自己管登录，不用那个自动登录的夹具。每个用例换一个来源地址：登录是按来源限流的
test.beforeEach(async ({ page }) => {
  await reportIp(page, randomIp());
});

/** 在登录页填邮箱和密码，点“登录”。 */
async function submitLogin(page: Page, password: string, email = E2E_EMAIL) {
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
}

test("没登录时访问首页会被带到登录页", async ({ page }) => {
  await open(page, "/");

  await expectSignedOut(page);
  await expect(page.getByRole("heading", { name: "小物盒" })).toBeVisible();
  await expect(page.getByLabel("邮箱")).toBeVisible();
  await expect(page.getByLabel("密码")).toBeVisible();
  await expect(page.getByRole("link", { name: "注册" })).toBeVisible();
  await expect(page.getByRole("link", { name: "忘记密码" })).toBeVisible();
});

test("密码不对时显示提示，还是进不去", async ({ page }) => {
  await open(page, "/login");
  await submitLogin(page, WRONG_PASSWORD);

  // 页面上还有 Next.js 自带的路由播报元素也是 alert 角色，所以按文字定位
  await expect(page.getByText("邮箱或密码不对")).toBeVisible();
  await expectSignedOut(page);

  await open(page, "/");
  await expectSignedOut(page);
});

test("没注册过的邮箱，和密码不对时是同一句话", async ({ page }) => {
  await open(page, "/login");
  await submitLogin(page, WRONG_PASSWORD, `nobody-${Date.now()}@example.com`);

  await expect(page.getByText("邮箱或密码不对")).toBeVisible();
  await expectSignedOut(page);
});

test("密码不对之后邮箱还留着，只重打密码就行", async ({ page }) => {
  await open(page, "/login");
  await submitLogin(page, WRONG_PASSWORD);
  await expect(page.getByText("邮箱或密码不对")).toBeVisible();

  // 密码框清掉了，邮箱不用重填
  await expect(page.getByLabel("邮箱")).toHaveValue(E2E_EMAIL);
  await page.getByLabel("密码").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();

  await expectSignedIn(page);
  await logout(page);
});

test("密码正确后进入首页，刷新后仍然保持登录", async ({ page }) => {
  await login(page);
  await expect(page).toHaveURL(/\/$/);

  await page.reload();
  await expectSignedIn(page);
  await expect(page).toHaveURL(/\/$/);

  await logout(page);
});

test("已经登录时打开登录页会直接回到首页", async ({ page }) => {
  await login(page);
  await expect(page).toHaveURL(/\/$/);

  await open(page, "/login");
  await expect(page).toHaveURL(/\/$/);
  await expectSignedIn(page);

  await logout(page);
});

test("首页不用记回跳地址", async ({ page }) => {
  await open(page, "/?q=test");
  await expect(page).toHaveURL(/\/login$/);

  await submitLogin(page, E2E_PASSWORD);
  await expect(page).toHaveURL(/\/$/);
  await expectSignedIn(page);

  await logout(page);
});

test("登录后回到原本要去的页面", async ({ page }) => {
  // 录入表单的网址上要带着盒子，所以先登录着把共用的盒子备好，再退出来
  await login(page);
  const target = `/items/new?box=${await sharedBox(page)}&category=game`;
  await logout(page);

  await open(page, target);
  await expect(page).toHaveURL(
    (url) => url.pathname === "/login" && url.searchParams.get("next") === target,
  );

  await submitLogin(page, E2E_PASSWORD);

  await expect(page).toHaveURL((url) => url.pathname + url.search === target);
  await expectSignedIn(page);

  await logout(page);
});

test("不接受指向别的网站的回跳地址", async ({ page }) => {
  await open(page, "/login?next=https://example.com/evil");
  await submitLogin(page, E2E_PASSWORD);

  await expect(page).toHaveURL(/\/$/);
  await expectSignedIn(page);

  await logout(page);
});

test("注册、找回密码、设密码这几页不用登录就能打开，账号页要登录", async ({ page }) => {
  await open(page, "/register");
  await expect(page.getByRole("button", { name: "注册" })).toBeVisible();

  await open(page, "/forgot-password");
  await expect(page.getByRole("button", { name: "发送邮件" })).toBeVisible();

  // 链接是假的，页面上会说用不了，但这一页本身打得开
  await open(page, "/set-password?token=not-a-real-token");
  await expect(page.getByRole("button", { name: "保存并登录" })).toBeVisible();

  await open(page, "/account");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount$/);
  await expectSignedOut(page);
});

test("没登录时图片接口和上传接口都拒绝访问", async ({ request }) => {
  const image = await request.get(
    "/media/00000000-0000-0000-0000-000000000000?size=thumb",
  );
  expect(image.status()).toBe(401);

  const upload = await request.post("/api/upload", {
    multipart: {
      file: { name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") },
    },
  });
  expect(upload.status()).toBe(401);
});
