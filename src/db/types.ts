// 查询构造器的两个类型：连接（Database）和它的事务（Tx）。这里只有类型，服务器和命令行脚本都能加载。
import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import type * as base from "./base.ts";
import type * as schema from "./schema.ts";

// 两份表结构（base.ts 和 schema.ts）合在一起才是全部的表，连接和事务都按它来认表
type Tables = typeof base & typeof schema;

export type Database = PostgresJsDatabase<Tables>;

// 事务里的那个连接
export type Tx = PostgresJsTransaction<Tables, ExtractTablesWithRelations<Tables>>;

/** 查库或者写库时传进来的连接：普通连接和事务都能用，各模块的查询与改动共用这一个类型。 */
export type DbExecutor = Database | Tx;
