// 把 src/db/migrations 里还没执行的迁移应用到数据库。用法：npm run db:migrate
import { existsSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL，请参照 .env.example 配置 .env");
  process.exit(1);
}

// 迁移必须串行执行，所以只开一个连接。
const client = postgres(url, { max: 1 });
try {
  await migrate(drizzle(client), { migrationsFolder: "./src/db/migrations" });
  console.log("迁移已全部应用");
} finally {
  await client.end();
}
