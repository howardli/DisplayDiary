// 端到端测试用的 test：每个用例开头登录、结尾退出，用例里不用再写这两段。
// 自己管登录的用例（auth.spec.ts、account.spec.ts）直接用 @playwright/test 的那一个。
import { expect, test as base } from "@playwright/test";
import { login, logout } from "./helpers";

export { expect };
export type { Page } from "@playwright/test";

export const test = base.extend<{ signedIn: void }>({
  signedIn: [
    async ({ page }, use) => {
      await login(page);
      await use();
      // 页面可能已经跳走了，退出按钮不一定还在，找不到就跳过
      const logoutButton = page.getByRole("button", { name: "退出登录" });
      if (await logoutButton.isVisible().catch(() => false)) await logout(page);
    },
    { auto: true },
  ],
});
