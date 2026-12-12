// 服务器启动时做的一次性检查。Next.js 在服务器起来的那一刻调 register，它跑完之前不接请求。
// 这里检查发邮件的配置（src/lib/mail/index.ts）、站点的地址（src/lib/core/site.ts）和会话密钥（src/lib/auth/session.ts）：
// 配置不全就不让启动，免得上线后运行到半路才报错。

export async function register(): Promise<void> {
  // Next.js 在每个运行时里都会调 register。发邮件那几个文件用了 Node 自带的东西，只在 Node 运行时里导入
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkMailer } = await import("@/lib/mail/index");
    const { checkAppUrl } = await import("@/lib/core/site");
    const { checkSessionSecret } = await import("@/lib/auth/session");
    checkMailer();
    checkAppUrl();
    checkSessionSecret();
  }
}
