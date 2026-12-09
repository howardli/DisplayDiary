// 测试服务器发出的邮件：它不真的发信，把每一封写成文件（见 src/lib/mail/file.ts，目录在 playwright.config.ts 的 E2E_MAIL_DIR）。
// 用例从这里读出发给某个邮箱的邮件，拿出里面的链接。
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { E2E_MAIL_DIR } from "../playwright.config";

export interface TestMail {
  to: string;
  subject: string;
  text: string;
}

/** 到现在为止发给某个邮箱的邮件，按发出的先后。 */
export async function mailsTo(email: string): Promise<TestMail[]> {
  const dir = path.resolve(E2E_MAIL_DIR);
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    // 还一封都没发过，目录都还没有
    return [];
  }
  // 文件名是发出去的时刻加一个流水号，按名字排就是按先后排
  const mails = await Promise.all(
    names
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map(async (name) => JSON.parse(await readFile(path.join(dir, name), "utf8")) as TestMail),
  );
  return mails.filter((mail) => mail.to === email);
}

/** 等到发给某个邮箱的邮件到了，交回最后那一封。 */
export async function lastMailTo(email: string): Promise<TestMail> {
  await expect
    .poll(async () => (await mailsTo(email)).length, { message: `等发给 ${email} 的邮件` })
    .toBeGreaterThan(0);
  const mails = await mailsTo(email);
  return mails[mails.length - 1];
}

/** 邮件正文里的第一个链接。 */
export function linkIn(mail: TestMail): string {
  const found = mail.text.match(/https?:\/\/[^\s]+/);
  if (!found) throw new Error(`这封邮件里没有链接：${mail.subject}`);
  return found[0];
}
