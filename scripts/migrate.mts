// 把 src/db/migrations 里还没执行的迁移应用到数据库。用法：npm run db:migrate
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { openClients } from "./lib/cli.mts";

// 迁移必须串行执行，所以只开一个连接。
const client = openClients(1);
try {
  await migrate(drizzle(client), { migrationsFolder: "./src/db/migrations" });
  console.log("迁移已全部应用");
} finally {
  await client.end();
}
