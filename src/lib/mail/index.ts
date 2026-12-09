import "server-only";
// 发邮件的实例。接口在 mail.ts，实现在 smtp.ts（走 SMTP）和 file.ts（写成本地文件），按 MAIL_TRANSPORT 挑。
// 只能在服务器端使用。
import { createFileMailer } from "./file.ts";
import type { Mailer } from "./mail.ts";
import { createSmtpMailer } from "./smtp.ts";

// 不写 MAIL_TRANSPORT 时用的那一种：开发时写文件（开发的人打开文件就能看到信），生产环境走 SMTP
const DEFAULT_TRANSPORT = process.env.NODE_ENV === "production" ? "smtp" : "file";

let instance: Mailer | undefined;

/** 按环境变量建一个。配置不全时抛错，错误里写了要配什么。 */
function createMailer(transport: string | undefined): Mailer {
  const kind = transport ?? DEFAULT_TRANSPORT;
  if (kind === "file") return createFileMailer(process.env.MAIL_DIR ?? "data/mail");
  if (kind !== "smtp") {
    throw new Error(`MAIL_TRANSPORT 只能写 smtp 或者 file，现在是“${kind}”`);
  }

  const { SMTP_HOST: host, SMTP_PORT: port, SMTP_USER: user, SMTP_PASS: pass, MAIL_FROM: from } =
    process.env;
  if (!host || !port || !user || !pass || !from) {
    throw new Error(
      "发邮件要配置 SMTP_HOST、SMTP_PORT、SMTP_USER、SMTP_PASS、MAIL_FROM，请参照 .env.example；" +
        "只想把邮件写到本地文件，就把 MAIL_TRANSPORT 写成 file",
    );
  }
  const numberPort = Number(port);
  if (!Number.isInteger(numberPort) || numberPort <= 0) {
    throw new Error(`SMTP_PORT 要是一个端口号，现在是“${port}”`);
  }
  return createSmtpMailer({ host, port: numberPort, user, pass, from });
}

/** 发邮件的实例。第一次用到时建出来，之后一直用同一个。 */
export function getMailer(): Mailer {
  instance ??= createMailer(process.env.MAIL_TRANSPORT);
  return instance;
}

/**
 * 启动服务器时检查一遍配置（src/instrumentation.ts 调它）。配置不全就在这儿报错，服务器起不来，
 * 别等到有人注册了才发现信发不出去：那时页面上只会显示“邮件已发出”。
 */
export function checkMailer(): void {
  getMailer();
}
