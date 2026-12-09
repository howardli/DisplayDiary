// 服务器启动时做的一次性检查。Next.js 在服务器起来的那一刻调 register，它跑完之前不接请求。
// 这里检查发邮件的配置（见 src/lib/mail/index.ts）和站点的地址（src/lib/auth/emails.ts）：
// 生产环境没配 SMTP 或者 APP_URL 就不让启动，免得有人注册了才发现信发不出去。

export async function register(): Promise<void> {
  // Next.js 在每个运行时里都会调 register。发邮件那几个文件用了 Node 自带的东西，只在 Node 运行时里导入
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkMailer } = await import("@/lib/mail/index");
    const { checkAppUrl } = await import("@/lib/auth/emails");
    checkMailer();
    checkAppUrl();
  }
}
