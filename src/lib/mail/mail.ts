// 发邮件的接口。实现在 smtp.ts（走 SMTP）和 file.ts（写成本地文件），取实例用 index.ts 的 getMailer。
// 这里只有类型，单独放一个文件，实现和用到 MailMessage 的调用方都从这儿拿，不用绕回 index.ts。

/** 要发出去的一封邮件。text 是纯文本的正文，html 是同一段内容的网页版。 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
