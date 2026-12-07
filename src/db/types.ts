// 查询构造器的两个类型：连接（Database）和它的事务（Tx）。这里只有类型，服务器和命令行脚本都能加载。
import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import type * as schema from "./schema.ts";

export type Database = PostgresJsDatabase<typeof schema>;

// 事务里的那个连接
export type Tx = PostgresJsTransaction<typeof schema, ExtractTablesWithRelations<typeof schema>>;
