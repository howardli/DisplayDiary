import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// 调高这些参数会更慢更安全。改了以后旧哈希仍然能校验，因为参数写在哈希里。
const DEFAULT_PARAMS = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 64;

type ScryptParams = { N: number; r: number; p: number };

/**
 * 哈希的形式是 "scrypt:N:r:p:盐:哈希"，盐和哈希都是十六进制。
 * 特意不用 $ 当分隔符：Next.js、Docker Compose 和 shell 都会把 $ 后面当成变量展开，
 * 放进 .env 或环境变量时很容易被悄悄改掉。
 */
const FORMAT = "scrypt";

function derive(password: string, salt: Buffer, params: ScryptParams) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, params, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

/** 生成可以放进环境变量 APP_PASSWORD_HASH 的密码哈希。 */
export async function hashPassword(
  password: string,
  params: ScryptParams = DEFAULT_PARAMS,
) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, params);
  return [
    FORMAT,
    params.N,
    params.r,
    params.p,
    salt.toString("hex"),
    hash.toString("hex"),
  ].join(":");
}

/** 校验密码。哈希缺失或格式不对时一律返回 false。 */
export async function verifyPassword(
  password: string,
  stored: string | undefined,
) {
  if (!stored) return false;

  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== FORMAT) return false;

  const params = { N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]) };
  const salt = Buffer.from(parts[4], "hex");
  const expected = Buffer.from(parts[5], "hex");
  if (
    !Number.isInteger(params.N) ||
    !Number.isInteger(params.r) ||
    !Number.isInteger(params.p) ||
    salt.length === 0 ||
    expected.length !== KEY_LENGTH ||
    // 十六进制里出现非法字符时 Buffer 会悄悄忽略，这里确认没有被忽略的
    parts[4].length !== salt.length * 2 ||
    parts[5].length !== expected.length * 2
  ) {
    return false;
  }

  const actual = await derive(password, salt, params);
  return timingSafeEqual(actual, expected);
}
