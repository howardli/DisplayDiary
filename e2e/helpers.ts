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
 * 打开首页的筛选面板。类别、标签、形态、排序、视图这些都在里面。
 * 在里面改了条件面板不会关，列表在后面即时刷新；要操作页面上的东西之前先把它收起来。
 */
export async function openFilters(page: Page) {
  await page.getByRole("button", { name: /^筛选/ }).click();
  await expect(page.getByRole("dialog", { name: "筛选" })).toBeVisible();
}

/** 按“完成”收起筛选面板。 */
export async function closeFilters(page: Page) {
  await page.getByRole("dialog", { name: "筛选" }).getByRole("button", { name: "完成" }).click();
  await expect(page.getByRole("dialog", { name: "筛选" })).toBeHidden();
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
 * 选中作品或版本后带出来的字段：同一套字段，带着值，只能看。按字段的名字找（isbn、platform、author 这些）。
 */
export const brought = (page: Page, key: string) =>
  page.locator(`[data-slot=locked-field][data-field=${key}]`);

/**
 * 表单最上面那张作品卡：选中的作品和版本，封面、标题、资料都在上面。
 * 带出来的资料在“更多信息”里还有一份（只能看），同一个词页面里会出现两次，所以要认卡片上的就限定在卡片里找。
 */
export const workCard = (page: Page) =>
  page.locator('[data-slot="work-card"]').filter({ visible: true });

/**
 * 录入表单里选填的东西都收在“更多信息”里。要填它们之前先点开；
 * 已经开着就不动（编辑一件填过的藏品时，表单会自己摊开）。
 */
export async function openDetails(page: Page) {
  const entry = page.getByText("更多信息", { exact: true }).filter({ visible: true });
  const open = await entry.locator("xpath=ancestor::details[1]").getAttribute("open");
  if (open === null) await entry.click();
}

/**
 * 日期只能从面板上选，不能打字。value 是 2019、2019-10 或者 2019-10-05：
 * 写到哪一层就选到哪一层，只选到年、年月的，选完把面板收起来。
 */
export async function pickDate(page: Page, label: string, value: string) {
  const [year, month, day] = value.split("-");
  await page.getByLabel(label, { exact: true }).click();
  const picker = page.getByRole("dialog", { name: "选择日期" }).filter({ visible: true });
  // 已经选到年月的，一打开停在月份或者日子那一层（接着往下选）：先点面包屑回到年份
  const crumb = picker.getByRole("button", { name: /^\d{4}年$/ });
  if ((await crumb.count()) > 0) await crumb.first().click();
  // 年份一页二十年，要的不在这一页就往早的翻
  const wanted = picker.getByRole("button", { name: year, exact: true });
  for (let turn = 0; (await wanted.count()) === 0 && turn < 20; turn += 1) {
    await picker.getByRole("button", { name: "更早的年份" }).click();
  }
  await wanted.click();
  if (month) {
    await picker.getByRole("button", { name: `${Number(month)}月`, exact: true }).click();
  }
  // 选了日子面板自己收起；只到年月的，点别处收起
  if (day) await picker.getByRole("button", { name: String(Number(day)), exact: true }).click();
  else await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
}
