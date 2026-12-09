import "server-only";
// 用 SMTP 发邮件（nodemailer）。哪一家都行：QQ、163、企业邮箱、阿里云邮件推送、腾讯云、Resend、SES 都有 SMTP 的入口。
// 只能在服务器端使用。
import { createTransport } from "nodemailer";
import type { Mailer, MailMessage } from "./mail.ts";

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  // 发件人，比如 "小物盒 <noreply@example.com>"
  from: string;
}

export function createSmtpMailer(config: SmtpConfig): Mailer {
  // 465 端口一开始就连加密的；别的端口先明文连上再升级，而且必须升级成功才发，
  // 不然账号密码是明文送出去的
  const transporter = createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.pass },
  });

  return {
    async send(message: MailMessage) {
      await transporter.sendMail({
        from: config.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    },
  };
}
