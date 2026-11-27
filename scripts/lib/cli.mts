// 脚本共用的小工具：读命令行参数、连数据库。

import { existsSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../../src/db/schema.ts";

/** 某个选项的值，比如 option("--limit") 取 --limit 50 里的 50。没给时是 undefined。 */
export function option(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

/**
 * 按 .env 里的 DATABASE_URL 连上数据库。
 * 要在用完之后调 close()，否则进程不会退出。
 */
export function openDb() {
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("缺少 DATABASE_URL，请参照 .env.example 配置 .env");
    process.exit(1);
  }
  const client = postgres(url, { max: 3 });
  return { db: drizzle(client, { schema }), close: () => client.end() };
}
