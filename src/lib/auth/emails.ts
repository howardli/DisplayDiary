// 发给用户的几封邮件的标题和正文：注册之后设密码的链接、重设密码的链接、“你已经注册过了”、密码被改过。
// 链接要写站点的完整地址，所以 APP_URL 得配对（见 README）。拼地址的 appUrl 分享页的预览卡片也用
// （src/app/s/[token]/page.tsx）。
import type { MailMessage } from "../mail/mail.ts";
import { TOKEN_TTL_MINUTES, type TokenPurpose } from "./model.ts";

const NAME = "小物盒";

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

// 放进网页版正文里的文字：几个有特殊含义的字符要换成它们的写法
const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** 链接能用的时长，按 model.ts 里的分钟数说给人听。 */
function validity(purpose: TokenPurpose): string {
  const minutes = TOKEN_TTL_MINUTES[purpose];
  return minutes % 60 === 0 ? `${minutes / 60} 小时` : `${minutes} 分钟`;
}

/**
 * 带链接的那两封邮件。action 是链接打开之后要登录、注册还是找回密码那一页的地址，带着令牌。
 * 邮箱地址只写在收件人上，不进正文，所以正文里不用收拾它。
 */
function linkMail(
  to: string,
  subject: string,
  lines: string[],
  link: string,
  linkText: string,
  purpose: TokenPurpose,
): MailMessage {
  const note = `链接 ${validity(purpose)}内有效，只能用一次。不是你本人操作的，不用管这封邮件。`;
  const linkLine = `点下面的链接${linkText}：${link}`;
  return {
    to,
    subject,
    text: [...lines, linkLine, note].join("\n\n") + "\n",
    html: [
      ...lines.map((line) => `<p>${escapeHtml(line)}</p>`),
      `<p><a href="${escapeHtml(link)}">点这里${escapeHtml(linkText)}</a></p>`,
      `<p>${escapeHtml(note)}</p>`,
    ].join("\n"),
  };
}

/** 注册：点链接去设密码。 */
export function signupMail(to: string, token: string): MailMessage {
  return linkMail(
    to,
    `设置你的${NAME}密码`,
    [`有人用这个邮箱注册了${NAME}。`],
    appUrl(`/set-password?token=${token}`),
    "设置密码，设好就能登录",
    "signup",
  );
}

/** 找回密码：点链接去重设密码。 */
export function resetMail(to: string, token: string): MailMessage {
  return linkMail(
    to,
    `重设你的${NAME}密码`,
    [`有人（多半是你自己）忘了${NAME}的密码。`],
    appUrl(`/set-password?token=${token}`),
    "重设密码",
    "reset",
  );
}

/** 已经有能登录的账号了，又来注册：不带链接，只告诉他去登录。 */
export function existingAccountMail(to: string): MailMessage {
  const text =
    `这个邮箱已经有${NAME}的账号了，不用再注册。\n\n` +
    `直接登录：${appUrl("/login")}\n` +
    `忘了密码就去这儿重设：${appUrl("/forgot-password")}\n\n` +
    "刚才不是你本人在注册的话，不用管这封邮件，你的密码没有变。\n";
  return {
    to,
    subject: `你已经注册过${NAME}了`,
    text,
    html: [
      `<p>这个邮箱已经有${NAME}的账号了，不用再注册。</p>`,
      `<p><a href="${appUrl("/login")}">直接登录</a>；忘了密码就去<a href="${appUrl("/forgot-password")}">找回密码</a>。</p>`,
      "<p>刚才不是你本人在注册的话，不用管这封邮件，你的密码没有变。</p>",
    ].join("\n"),
  };
}

/** 密码被改了（自己改的，或者走邮件重设的）：说一声，不是本人改的就得知道。 */
export function passwordChangedMail(to: string): MailMessage {
  const text =
    `这个邮箱的${NAME}密码刚刚被改了。\n\n` +
    "是你本人改的就不用管。\n" +
    `不是的话，马上通过找回密码重新设一个：${appUrl("/forgot-password")}\n`;
  return {
    to,
    subject: `你的${NAME}密码改过了`,
    text,
    html: [
      `<p>这个邮箱的${NAME}密码刚刚被改了。</p>`,
      "<p>是你本人改的就不用管。</p>",
      `<p>不是的话，马上<a href="${appUrl("/forgot-password")}">通过找回密码重新设一个</a>。</p>`,
    ].join("\n"),
  };
}
