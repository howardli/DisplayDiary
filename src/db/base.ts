import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// 表结构分在两个文件里。这里是最底下的那一部分：各表共用的列，加上用户、空间、成员、会话、
// 邮件里的令牌和限流的计数。藏品那边的表在 schema.ts，它们都挂在空间下面，所以从这里拿共用的列和 spaces。
// 两份表结构由 index.ts、types.ts 和 scripts/lib/cli.mts 合起来用。

// 所有表共用的列，写成函数是为了每次调用都生成一个新的列定义。
export const id = () => uuid("id").defaultRandom().primaryKey();
export const createdAt = () =>
  timestamp("created_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow();
export const updatedAt = () =>
  timestamp("updated_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
// 模板相关的字段取值都放在这个 jsonb 里，字段清单见 src/lib/templates/definition.ts。
export const attributes = () =>
  jsonb("attributes")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({});

/**
 * 空间是数据的归属单位。每个人注册后有一个自己的空间，第一次用到时建出来（见 src/lib/spaces/mutations.ts）。
 */
export const spaces = pgTable("spaces", {
  id: id(),
  // 每个空间一个唯一的短名。自己的空间固定是 u-加用户编号：同一个人同时来两次，也只建得出一个
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  // 首页的盒子按什么排：manual 是手动排出来的顺序（默认），其余见 src/lib/areas/order.ts。
  // 记在空间上：一个空间只有一个首页，盒子的清单就这一份。
  // 自动排的也能挪，挪了之后看到的顺序就成了盒子自己的顺序，这一列跟着改成 manual（见 src/lib/areas/mutations.ts）
  boxSort: text("box_sort").notNull().default("manual"),
  createdAt: createdAt(),
});

/**
 * 用户：用邮箱注册和登录。注册时先建一行只有邮箱的，点了邮件里的链接设了密码才能登录（见 src/lib/auth/actions.ts）。
 */
export const users = pgTable(
  "users",
  {
    id: id(),
    // 一律存成小写，查找之前也先转成小写（src/lib/auth/model.ts 的 normalizeEmail）
    email: text("email").notNull(),
    // 默认是邮箱 @ 前面那一段
    name: text("name").notNull(),
    // scrypt 的哈希，格式见 src/lib/auth/password.ts。空表示还没设密码，登录不通过
    passwordHash: text("password_hash"),
    // 最后一次证明这个邮箱是本人的时间：点了注册或者重设密码的邮件里的链接
    emailVerifiedAt: timestamp("email_verified_at", { mode: "date", withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // 邮箱不分大小写
    uniqueIndex("users_email_unique_idx").on(sql`lower(${t.email})`),
  ],
);

/** 成员关系：谁在哪个空间里，是什么角色（owner | editor | viewer）。自己的空间里，本人是 owner。 */
export const spaceMembers = pgTable(
  "space_members",
  {
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("viewer"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.spaceId, t.userId] }),
    // 按人找他的空间
    index("space_members_user_idx").on(t.userId),
  ],
);

/**
 * 会话：一行一次登录。cookie 里是一个随机的令牌（加密过，见 src/lib/auth/session.ts），这里只存它的哈希，
 * 编号就是哈希。删掉这一行，这次登录就作废了：退出、改密码、重设密码、退出所有设备都靠它。
 */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { mode: "date", withTimezone: true }).notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/**
 * 邮件里那个只能用一次的令牌：注册之后设密码，忘了密码之后重设密码。
 * 和会话一样只存哈希（src/lib/auth/token.ts），用过就删。
 */
export const emailTokens = pgTable(
  "email_tokens",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // signup | reset
    purpose: text("purpose").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { mode: "date", withTimezone: true }).notNull(),
  },
  // 同一个人同一种用途只留最新一封邮件里的令牌，并发重发时靠唯一约束原子覆盖
  (t) => [uniqueIndex("email_tokens_user_purpose_unique_idx").on(t.userId, t.purpose)],
);

/**
 * 限流的计数，一行一个键：数到了几次、什么时候清零。登录和发邮件各按来源、按邮箱记数（规矩见 src/lib/auth/throttle.ts）。
 * 记在库里而不是进程里：重启不清零，换了机器也还在。
 */
export const throttles = pgTable("throttles", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { mode: "date", withTimezone: true }).notNull(),
});

export type User = typeof users.$inferSelect;
