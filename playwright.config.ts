import { defineConfig } from "@playwright/test";

const port = 3100;
const baseURL = `http://127.0.0.1:${port}`;
// 用例里要另开一个“设备”（另一个浏览器上下文）时用得上
const E2E_BASE_URL = baseURL;
// 以下几项只给测试用的服务器使用，和 .env 里的真实密码无关。
const E2E_DATABASE_URL =
  "postgres://displaydiary:displaydiary@127.0.0.1:5433/displaydiary_test";
// 测试服务器存图片的目录，和开发数据分开。开始前清空测试库的时候要把这里的文件也清掉
const E2E_DATA_DIR = "data-test/media";
// 假的豆瓣，端口定死：测试服务器的环境变量要在它启动之前就写好
const E2E_DOUBAN_PORT = 3199;
// 测试用的账号：global-setup 直接写进测试库（见 e2e/seed-test-account.ts），大多数用例开头用它登录
const E2E_EMAIL = "e2e@example.com";
const E2E_PASSWORD = "display-diary-e2e";
// 测试服务器发出去的邮件都写成文件放在这里，用例从里面读出链接（见 src/lib/mail/file.ts）
const E2E_MAIL_DIR = "data-test/mail";
const E2E_SESSION_SECRET =
  "6a24a43b0513b649973a423e5b1a65a384dafcf300f63029fc9a7fcea484b564";

export default defineConfig({
  testDir: "./e2e",
  // 每次运行之前清空测试库，不留上一次的东西
  globalSetup: "./e2e/global-setup.ts",
  // 所有测试共用一个数据库，必须一个跑完再跑下一个。
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  // 开发服务器第一次打开一个页面要现编译，会慢一些，所以等待的时间放宽
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
    actionTimeout: 15_000,
  },
  webServer: {
    // 先把测试数据库的表建好，再启动测试用的服务器。
    command: `npm run db:migrate && npm run dev -- -p ${port} -H 127.0.0.1`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      // 独立的测试数据库和图片目录，不碰开发数据
      DATABASE_URL: E2E_DATABASE_URL,
      DATA_DIR: E2E_DATA_DIR,
      NEXT_DIST_DIR: ".next-e2e",
      // 邮件不真的发出去，写成文件；邮件里的链接指向测试服务器自己
      MAIL_TRANSPORT: "file",
      MAIL_DIR: E2E_MAIL_DIR,
      APP_URL: baseURL,
      // 录入时贴链接收录书和唱片是开着的，但问的是一台假的豆瓣（见 e2e/subject-link.spec.ts），不碰真的豆瓣。
     // 唱片的地址带着 /music 这一段，假的服务器靠它分清是书还是唱片
      DOUBAN_BOOK_ORIGIN: `http://127.0.0.1:${E2E_DOUBAN_PORT}`,
      DOUBAN_MUSIC_ORIGIN: `http://127.0.0.1:${E2E_DOUBAN_PORT}/music`,
      // 仅测试服务器允许从本机 127.0.0.1 临时图片服务拉封面，生产环境不设此变量
      ALLOW_LOCAL_COVERS: "1",
      SESSION_SECRET: E2E_SESSION_SECRET,
    },
  },
});

export {
  E2E_BASE_URL,
  E2E_DATABASE_URL,
  E2E_DATA_DIR,
  E2E_DOUBAN_PORT,
  E2E_EMAIL,
  E2E_MAIL_DIR,
  E2E_PASSWORD,
};
