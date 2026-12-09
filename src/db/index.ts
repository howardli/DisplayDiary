import "server-only";
// 网站用的数据库连接。只有服务器上的代码（页面、服务器操作、接口）从这里拿；
// 命令行脚本不走这儿，自己按 .env 开连接（见 scripts/lib/cli.mts），所以它们能直接用 node 加载。
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as base from "./base.ts";
import * as schema from "./schema.ts";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("缺少 DATABASE_URL，请参照 .env.example 配置 .env");
}

// 开发时热更新会反复加载这个模块，把连接池挂在全局，避免越开越多。
const globalForDb = globalThis as unknown as { pgClient?: postgres.Sql };

const client =
  globalForDb.pgClient ?? postgres(databaseUrl, { max: 10, connect_timeout: 5 });

if (process.env.NODE_ENV !== "production") {
  globalForDb.pgClient = client;
}

export const db = drizzle(client, { schema: { ...base, ...schema } });
