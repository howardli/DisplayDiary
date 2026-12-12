// 脚本共用的小工具：读命令行参数、原子写 JSON 文件、连数据库、导入脚本之间的锁、等一会儿。

import { existsSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as base from "../../src/db/base.ts";
import * as schema from "../../src/db/schema.ts";

/** 等一会儿（毫秒）。导入脚本把请求隔开、被拦之后歇一会儿都用它。 */
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** 原子写 JSON 文件：先写到旁边的临时文件再改名，写到一半断了也不会留下半截。 */
export async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await writeFile(`${filePath}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  await rename(`${filePath}.tmp`, filePath);
}

/** 某个选项的值，比如 option("--limit") 取 --limit 50 里的 50。没给时是 undefined。 */
export function option(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

/** 按 .env 里的 DATABASE_URL 开一个连接池，最多 max 个连接。环境里已经有 DATABASE_URL 的话以它为准（端到端测试就是这么连测试库的）。 */
export function openClients(max: number) {
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("缺少 DATABASE_URL，请参照 .env.example 配置 .env");
    process.exit(1);
  }
  return postgres(url, { max });
}

/**
 * 按 .env 里的 DATABASE_URL 连上数据库。
 * 要在用完之后调 close()，否则进程不会退出。
 */
export function openDb() {
  const client = openClients(3);
  return { db: drizzle(client, { schema: { ...base, ...schema } }), close: () => client.end() };
}

// 这把咨询锁的编号，随便定的，只要不和这个库上别的咨询锁撞上就行
const IMPORT_LOCK = 20261202;

/**
 * 导入 LaunchBox 数据的脚本之间的锁（catalog:games 和 catalog:sync）：同一个库上同时只让一个导。
 * 两个一起导会重复下同一张封面，还容易把图片服务器惹得拦人。
 * 锁记在数据库里，是 Postgres 的咨询锁：挂着它的那个连接一断，锁就自己放开，
 * 所以进程被杀、机器断电都不会留下一把没人用的锁。换了机器、换了目录也还是同一把。
 * 没拿到时返回 null，就是别的导入还在跑。
 */
export async function openImportLock(): Promise<(() => Promise<void>) | null> {
  // 锁跟着连接走，所以单独开一个连接，一直开着
  const client = openClients(1);
  const [row] = await client`select pg_try_advisory_lock(${IMPORT_LOCK}::bigint) as locked`;
  if (!row?.locked) {
    await client.end();
    return null;
  }
  return async () => {
    await client`select pg_advisory_unlock(${IMPORT_LOCK}::bigint)`;
    await client.end();
  };
}
