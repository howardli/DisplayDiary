// 站点的完整地址（APP_URL）：邮件里的链接（src/lib/auth/emails.ts）、分享页的预览卡片（src/app/s/[token]/page.tsx）
// 和启动检查（src/instrumentation.ts）都用它。

/**
 * 站点上一个页面的完整地址。开发时不配 APP_URL 就是本机的 3000 端口，生产环境必须配。
 * 末尾多写的斜杠去掉，免得拼出两个。
 */
export function appUrl(pathname: string): string {
  const base =
    process.env.APP_URL ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
  if (!base) {
    throw new Error(
      "生产环境要配置 APP_URL（站点的地址，比如 https://example.com）：邮件里的链接要写完整的地址",
    );
  }
  return base.replace(/\/+$/, "") + pathname;
}

/** 启动服务器时检查 APP_URL 配没配（src/instrumentation.ts 调它）。 */
export function checkAppUrl(): void {
  appUrl("/login");
}
