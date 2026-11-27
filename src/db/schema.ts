import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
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

// 所有表共用的列，写成函数是为了每次调用都生成一个新的列定义。
const id = () => uuid("id").defaultRandom().primaryKey();
const createdAt = () =>
  timestamp("created_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
// 类别相关的字段都放在这个 jsonb 里，字段清单见 src/lib/categories/registry.ts。
const attributes = () =>
  jsonb("attributes")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({});

/**
 * 空间是数据的归属单位。第一版只有一个默认空间。
 */
export const spaces = pgTable("spaces", {
  id: id(),
  // personal 固定留给默认空间，以后每个空间一个唯一的短名。
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

/**
 * 用户和成员关系。第一版还没有界面，先把表留出来。
 */
export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const spaceMembers = pgTable(
  "space_members",
  {
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // owner | editor | viewer
    role: text("role").notNull().default("viewer"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.spaceId, t.userId] })],
);

/**
 * 作品：抽象的那个东西，比如一款游戏、一张专辑、一本书。
 */
export const works = pgTable(
  "works",
  {
    id: id(),
    // 归属的空间。留空表示公共目录，留给社区阶段。
    ownerSpaceId: uuid("owner_space_id").references(() => spaces.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    category: text("category").notNull(),
    attributes: attributes(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("works_owner_space_idx").on(t.ownerSpaceId),
    index("works_category_idx").on(t.category),
    // 标题搜索用的三元组索引，中文子串也能命中。
    index("works_title_trgm_idx").using("gin", sql`${t.title} gin_trgm_ops`),
  ],
);

/**
 * 作品之间的关系，比如“重制自”“续作”。from 指向 to。
 */
export const workRelations = pgTable(
  "work_relations",
  {
    id: id(),
    fromWorkId: uuid("from_work_id")
      .notNull()
      .references(() => works.id, { onDelete: "cascade" }),
    toWorkId: uuid("to_work_id")
      .notNull()
      .references(() => works.id, { onDelete: "cascade" }),
    // 取值见 src/lib/categories/registry.ts 里的 RELATION_TYPES。
    type: text("type").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("work_relations_unique_idx").on(
      t.fromWorkId,
      t.toWorkId,
      t.type,
    ),
  ],
);

/**
 * 版本：作品的一次具体发行，比如 Switch 港中版、初版、再版。
 * 条码、平台、形态（实体/数字）等都在 attributes 里。
 */
export const editions = pgTable(
  "editions",
  {
    id: id(),
    workId: uuid("work_id")
      .notNull()
      .references(() => works.id, { onDelete: "cascade" }),
    // 含义同 works.owner_space_id。
    ownerSpaceId: uuid("owner_space_id").references(() => spaces.id, {
      onDelete: "cascade",
    }),
    attributes: attributes(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("editions_work_idx").on(t.workId)],
);

/**
 * 展示区：首页上的一个陈列区，比如“唱片区”“游戏区”。
 * 哪些藏品放进哪个区、区里的先后顺序都由使用者自己定。
 */
export const areas = pgTable(
  "areas",
  {
    id: id(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // 展示区在首页上从上到下的顺序
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // 同一个空间里名字不能重复，不分大小写
    uniqueIndex("areas_space_name_unique_idx").on(t.spaceId, sql`lower(${t.name})`),
    index("areas_space_order_idx").on(t.spaceId, t.sortOrder),
  ],
);

/**
 * 藏品：你手里那一份。editionId 为空表示非标品，比如手工作品。
 */
export const items = pgTable(
  "items",
  {
    id: id(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    // 展示用的标题。有作品层时等于作品标题。
    title: text("title").notNull(),
    editionId: uuid("edition_id").references(() => editions.id, {
      onDelete: "set null",
    }),
    attributes: attributes(),
    // 属于哪个展示区。空表示还没归类。展示区被删除后藏品自动回到未归类。
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "set null" }),
    // 在展示区里的位置，从 0 开始。没归类时这个值没有意义。
    position: integer("position").notNull().default(0),
    // 以下为所有类别共通的信息。
    acquiredAt: date("acquired_at", { mode: "string" }),
    // 金额存最小货币单位的整数，比如分。
    price: integer("price"),
    currency: text("currency").notNull().default("CNY"),
    source: text("source"),
    location: text("location"),
    notes: text("notes"),
    // private | link | public。第一版只有 private，留字段是为了以后做分享。
    visibility: text("visibility").notNull().default("private"),
    // 套装用的父子关系，第一版没有界面。
    parentItemId: uuid("parent_item_id").references((): AnyPgColumn => items.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("items_space_category_idx").on(t.spaceId, t.category),
    index("items_edition_idx").on(t.editionId),
    index("items_area_position_idx").on(t.areaId, t.position),
    index("items_title_trgm_idx").using("gin", sql`${t.title} gin_trgm_ops`),
    index("items_attributes_gin_idx").using(
      "gin",
      sql`${t.attributes} jsonb_path_ops`,
    ),
  ],
);

/**
 * 图片：藏品照片或版本的官方封面。上传后先生成一行，保存藏品时再关联上去，
 * 所以 item_id 和 edition_id 可以同时为空（还没关联），但不能同时有值。
 */
export const media = pgTable(
  "media",
  {
    id: id(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }),
    editionId: uuid("edition_id").references(() => editions.id, {
      onDelete: "cascade",
    }),
    // 藏品的主图。每个藏品最多一张。
    isCover: boolean("is_cover").notNull().default(false),
    // 照片的显示顺序。
    sortOrder: integer("sort_order").notNull().default(0),
    // 摆正方向后的原始尺寸。
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    // 三档尺寸各自的存储 key，格式见 src/lib/images/pipeline.ts。
    originalKey: text("original_key").notNull(),
    originalMime: text("original_mime").notNull(),
    mediumKey: text("medium_key").notNull(),
    thumbKey: text("thumb_key").notNull(),
    bytes: integer("bytes").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("media_item_idx").on(t.itemId),
    index("media_edition_idx").on(t.editionId),
    check(
      "media_single_owner_check",
      sql`${t.itemId} is null or ${t.editionId} is null`,
    ),
  ],
);

export type Space = typeof spaces.$inferSelect;
export type Work = typeof works.$inferSelect;
export type WorkRelation = typeof workRelations.$inferSelect;
export type Edition = typeof editions.$inferSelect;
export type Area = typeof areas.$inferSelect;
export type Item = typeof items.$inferSelect;
export type Media = typeof media.$inferSelect;
