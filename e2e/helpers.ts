import { expect, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "../playwright.config";

/** 应用里每个页面都有的退出按钮，用它判断当前是不是已经登录。 */
export async function expectSignedIn(page: Page) {
  await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();
}

export async function expectSignedOut(page: Page) {
  await expect(page).toHaveURL(/\/login($|\?)/);
  await expect(page.getByRole("button", { name: "登录" })).toBeVisible();
}

/** 登录，并确认回到了应用里。已经登录的话什么都不用做。 */
export async function login(page: Page) {
  await open(page, "/login");
  // 已经登录时登录页会直接跳走，不会出现密码框
  const password = page.getByLabel("密码");
  if (await password.isVisible()) {
    await password.fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "登录" }).click();
  }
  await expectSignedIn(page);
}

/** 退出登录，并确认回到了登录页。每个测试结束时调用，不影响下一个测试。 */
export async function logout(page: Page) {
  await page.getByRole("button", { name: "退出登录" }).click();
  await expectSignedOut(page);
}

/**
 * 打开一个页面，等浏览器接管完成再返回。
 *
 * 依赖请求数据的内容是先由服务器流式送来（放在一个隐藏的容器里），
 * 等浏览器接管页面时再渲染一遍。接管之前页面里同时有两份，定位元素会撞车，
 * 所以要等隐藏的那份被移除。
 */
export async function open(page: Page, path: string) {
  await page.goto(path);
  // S: 是服务器先送来的那份内容，B: 是等着被替换的占位。
  await expect(page.locator("[id^='S:'], [id^='B:']")).toHaveCount(0);
  // 内容有时要等浏览器接管之后才画出来，所以再等网络静下来（脚本都加载完了）。
  await page.waitForLoadState("networkidle");
}

/**
 * 录入表单里选填的东西都收在“更多信息”里。要填它们之前先点开；
 * 已经开着就不动（编辑一件填过的藏品时，表单会自己摊开）。
 */
export async function openDetails(page: Page) {
  const entry = page.getByText("更多信息", { exact: true }).filter({ visible: true });
  const open = await entry.locator("xpath=ancestor::details[1]").getAttribute("open");
  if (open === null) await entry.click();
}
