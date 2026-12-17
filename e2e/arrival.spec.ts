import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "./test";
import { sharedBox } from "./helpers";

// 页面内容到了从下面浮上来（components/shared/page-bits.tsx 的 PageContent、arriving.tsx）。
// 它是普通的 CSS 劘画：动画在播的时候页面就得能点。以前用的是浏览器的页面过渡，
// 过渡在跑的那半秒钟里浏览器只放快照，内容刚出来就点的人白点一下。

/** 现在看得见的那一页的内容（main）。占位块的 main 带着 aria-busy，不算；页内跳转以后上一个页面还藏在文档里，所以只认看得见的。 */
const content = (page: Page) => page.locator(".arrival > main:not([aria-busy='true'])").filter({ visible: true });

/**
 * 把以后打开的每个页面里浮上来的动画放慢：本来只有半秒，机器慢一点的话等点下去早就播完了，
 * 量不出“动画还在播的时候”。写在文档一开头：页面刚 commit 的时候连 head 都还没有，addStyleTag 写不进去。
 */
const slowDownFromNowOn = (page: Page, seconds: number) =>
  page.addInitScript((duration) => {
    new MutationObserver((_, observer) => {
      if (!document.head) return;
      const style = document.createElement("style");
      style.textContent = `.arrival:not(.arrived) > main:not([aria-busy='true']) { animation-duration: ${duration}s !important; }`;
      document.head.appendChild(style);
      observer.disconnect();
    }).observe(document, { childList: true });
  }, seconds);

/**
 * 打开一个页面，不等它稳定，内容一露面就按坐标点一下。
 * 不用 locator.click()：它会替人等到元素不再动、点到为止，那半秒钟里点不点得中就被它盖过去了。
 */
async function clickAsSoonAsItShows(page: Page, path: string, target: Locator) {
  await page.goto(path, { waitUntil: "commit" });
  await target.waitFor({ state: "visible" });
  const box = await target.boundingBox();
  if (!box) throw new Error("要点的位置没量出来");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test("内容刚露面、还在往上浮的时候就能点：一露面就点输入框，焦点就在里面", async ({ page }) => {
  const boxId = await sharedBox(page);
  slowDownFromNowOn(page, 3);
  // 服务器先送来的那一份、后来画出来的那一份会短暂同时存在，所以只认看得见的
  const targets: [string, string, Locator][] = [
    ["录入表单的标题框", `/items/new?box=${boxId}&category=book`, page.getByLabel("标题").filter({ visible: true })],
    ["盒子里搜索框", `/boxes/${boxId}`, page.getByPlaceholder("搜索标题").filter({ visible: true })],
  ];
  for (const [name, path, target] of targets) {
    await clickAsSoonAsItShows(page, path, target);
    // 点的时候动画确实还在播：人看得见内容还在变实
    expect(Number(await content(page).evaluate((element) => getComputedStyle(element).opacity)), name).toBeLessThan(1);
    await expect(target, name).toBeFocused();
  }
});

test("浮上来只浮第一次：动画还没播完就点进了别的页，后退回来不再浮一遍", async ({ page }) => {
  const boxId = await sharedBox(page);
  // 放得很慢：开发服务器上页内跳转本身就要好几秒，要保证首页被藏起来的时候它的动画还没播完
  slowDownFromNowOn(page, 30);
  await clickAsSoonAsItShows(page, "/", page.locator(`main a[href="/boxes/${boxId}"]`).filter({ visible: true }));
  await expect(page).toHaveURL(new RegExp(`/boxes/${boxId}$`));
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);

  // 首页露面了，内容直接是画好的样子：没有动画在播
  await expect(content(page)).toBeVisible();
  expect(await content(page).evaluate((element) => element.getAnimations().length)).toBe(0);
});

test.describe("系统里关了动画的人", () => {
  test.use({ reducedMotion: "reduce" });

  test("内容直接是画好的样子，不浮上来", async ({ page }) => {
    const boxId = await sharedBox(page);
    await page.goto(`/items/new?box=${boxId}&category=book`, { waitUntil: "commit" });
    await content(page).waitFor({ state: "visible" });
    expect(await content(page).evaluate((element) => element.getAnimations().length)).toBe(0);
  });
});
