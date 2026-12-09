import "server-only";
// 把邮件写成一个个 JSON 文件：开发、单元测试和端到端测试用它，不连真的邮件服务器，发出去的信打开文件就能看。
// 端到端测试从这里读出邮件里的链接（见 e2e/mail.ts）。只能在服务器端使用。
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Mailer } from "./mail.ts";

export function createFileMailer(dir: string): Mailer {
  // 同一台服务器上发出去的第几封，接在时间后面：同一毫秒发两封也不会互相覆盖
  let sent = 0;

  return {
    async send(message) {
      await mkdir(dir, { recursive: true });
      const name = `${Date.now()}-${String(++sent).padStart(6, "0")}`;
      // 先写到一个临时名字下，写完再改成正式的名字：读的人只会看到写完整的文件，不会读到写了一半的
      const part = path.join(dir, `${name}.part`);
      await writeFile(part, JSON.stringify({ ...message, at: new Date().toISOString() }, null, 2));
      await rename(part, path.join(dir, `${name}.json`));
    },
  };
}
