// 生成登录密码的哈希。用法：npm run hash-password -- "你的密码"
import { hashPassword } from "../src/lib/auth/password.ts";

const password = process.argv[2];
if (!password) {
  console.error('用法：npm run hash-password -- "你的密码"');
  process.exit(1);
}

console.log(await hashPassword(password));
