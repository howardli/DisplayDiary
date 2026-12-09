import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// drizzle-kit 不会自己读 .env，这里手动加载。
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("缺少 DATABASE_URL，请参照 .env.example 配置 .env");
}

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/db/schema.ts", "./src/db/base.ts"],
  out: "./src/db/migrations",
  dbCredentials: {
    url: databaseUrl,
  },
});
