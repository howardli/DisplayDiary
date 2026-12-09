import postgres from "postgres";
import { E2E_DATABASE_URL, E2E_EMAIL, E2E_PASSWORD } from "../playwright.config";
import { hashPassword } from "../src/lib/auth/password.ts";

/**
 * 给测试库备一个能登录的账号：大多数用例开头用它登录（见 helpers.ts 的 login）。
 * 密码的哈希用的是应用里同一套算法，不是写死的一串。已经有这个账号时只把密码对齐。
 */
export async function seedTestAccount(): Promise<void> {
  const sql = postgres(E2E_DATABASE_URL, { max: 1 });
  const passwordHash = await hashPassword(E2E_PASSWORD);
  try {
    const updated = await sql`update users set password_hash = ${passwordHash}
      where email = ${E2E_EMAIL}`;
    if (updated.count === 0) {
      await sql`insert into users (email, name, password_hash, email_verified_at)
        values (${E2E_EMAIL}, '测试', ${passwordHash}, now())`;
    }
  } finally {
    await sql.end({ timeout: 2 });
  }
}
