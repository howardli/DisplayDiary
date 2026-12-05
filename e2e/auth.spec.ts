import { expect, test } from "@playwright/test";
import { expectSignedIn, expectSignedOut, login, logout, open, sharedBox } from "./helpers";

const WRONG_PASSWORD = "definitely-wrong-password";

test("没登录时访问首页会被带到登录页", async ({ page }) => {
  await open(page, "/");

  await expectSignedOut(page);
  await expect(page.getByRole("heading", { name: "小物盒" })).toBeVisible();
  await expect(page.getByLabel("密码")).toBeVisible();
});

test("密码不对时显示提示，还是进不去", async ({ page }) => {
  await open(page, "/login");
  await page.getByLabel("密码").fill(WRONG_PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();

  // 页面上还有 Next.js 自带的路由播报元素也是 alert 角色，所以按文字定位
  await expect(page.getByText("密码不对")).toBeVisible();
  await expectSignedOut(page);

  await open(page, "/");
  await expectSignedOut(page);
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

  await page.getByLabel("密码").fill("display-diary-e2e");
  await page.getByRole("button", { name: "登录" }).click();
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

  await page.getByLabel("密码").fill("display-diary-e2e");
  await page.getByRole("button", { name: "登录" }).click();

  await expect(page).toHaveURL((url) => url.pathname + url.search === target);
  await expectSignedIn(page);

  await logout(page);
});

test("不接受指向别的网站的回跳地址", async ({ page }) => {
  await open(page, "/login?next=https://example.com/evil");
  await page.getByLabel("密码").fill("display-diary-e2e");
  await page.getByRole("button", { name: "登录" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expectSignedIn(page);

  await logout(page);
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
