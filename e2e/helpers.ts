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

/** 登录，并确认回到了应用里。 */
export async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("密码").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "登录" }).click();
  await expectSignedIn(page);
}

/** 退出登录，并确认回到了登录页。每个测试结束时调用，不影响下一个测试。 */
export async function logout(page: Page) {
  await page.getByRole("button", { name: "退出登录" }).click();
  await expectSignedOut(page);
}
