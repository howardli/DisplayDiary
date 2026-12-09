import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// 密码的哈希和校验（scrypt）。服务器和脚本用，端到端测试也拿它给测试账号生成哈希；浏览器里的代码不用它。

// 强度按 OWASP 给的下限来：N=2^17，算一次大约要 128MB 内存、零点几秒。
// 调高这些参数会更慢更安全。改了以后旧的哈希仍然能校验，因为参数写在哈希里。
const DEFAULT_PARAMS = { N: 131072, r: 8, p: 1 };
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
    scrypt(
      password,
      salt,
      KEY_LENGTH,
      // Node 默认只肯给 32MB 内存，不够用，要把上限一起调上去
      { ...params, maxmem: 256 * params.N * params.r * params.p },
      (error, derived) => {
        if (error) reject(error);
        else resolve(derived);
      },
    );
  });
}

/** 生成一个密码的哈希。 */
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

/**
 * 邮箱没注册、或者还没设密码时，拿来照样算一遍的哈希：和真的花一样的时间，
 * 从快慢上看不出一个邮箱有没有注册（见 actions.ts 的 login）。
 * 它的参数要和 DEFAULT_PARAMS 一样才花一样的时间，password.test.ts 守着这一点。
 */
export const DUMMY_HASH =
  "scrypt:131072:8:1:ba0a9416d3f27fba32b8cbd45d18226e:188ca58079a45f5797d440bd78896ce41b06da843a51540685f28201354c69adfe3146c597e58fe3b40d7364d9ab44b0a3772d7a297bcda890360255f643a3f3";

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
