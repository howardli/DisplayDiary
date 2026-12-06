import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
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
import type { OwnField } from "@/lib/templates/fields";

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
// 模板相关的字段取值都放在这个 jsonb 里，字段清单见 src/lib/templates/registry.ts。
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
 * 模板：一套字段，分作品、版本、藏品三层，决定按它来记的东西要填什么。
 * 它和类别是两回事：类别是录入时选的分类，用哪个模板由类别自己挑；几个类别可以共用一个模板。
 * 作品认的是模板：同一个模板下的作品都放在一起，公共目录里的作品也是按模板归类的。
 * 归属的空间留空的是自带的（书籍、唱片、游戏）：所有空间都能用，但没有哪个空间能改它的名字或删它。
 */
export const templates = pgTable(
  "templates",
  {
    // 自带的用固定的短名；自己建的是随机编号
    id: text("id").primaryKey(),
    ownerSpaceId: uuid("owner_space_id").references(() => spaces.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // 同一个空间里名字不能重复，不分大小写
    uniqueIndex("templates_space_name_unique_idx").on(
      t.ownerSpaceId,
      sql`lower(${t.name})`,
    ),
  ],
);

/**
 * 一个空间在一个模板上自己定的那部分。自带的模板本身不能改，往上加的字段记在这里；
 * 自己建的模板没有自带的部分，全部字段都在这里。
 * 自带字段本身（比如书的作者、出版社）写在代码里，见 src/lib/templates/registry.ts。
 */
export const templateFields = pgTable(
  "template_fields",
  {
    templateId: text("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "cascade" }),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    // 区分实体和数字两种形态。自带的三个都区分
    hasFormat: boolean("has_format").notNull().default(false),
    // 自己加的字段，每个记着在哪一层
    fields: jsonb("fields")
      .$type<OwnField[]>()
      .notNull()
      .default([]),
    // 打标签时点一下就能加上的几个
    suggestedTags: jsonb("suggested_tags")
      .$type<string[]>()
      .notNull()
      .default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.templateId, t.spaceId] })],
);

/**
 * 类别：录入时可以选的分类，比如书籍、唱片、游戏，自己也可以新建。
 * 每个类别用一个模板（template_id），模板决定要填哪些字段。类别和模板各自独立，几个类别可以共用一个模板。
 * 归属的空间留空的是内置的：所有空间都能用，但没有哪个空间能改它或删它。
 * other 这一个表示“自由添加”：没有选类别的藏品都记在它下面，它没有模板。
 */
export const categories = pgTable(
  "categories",
  {
    // 内置的用固定的短名；自己建的是随机编号
    id: text("id").primaryKey(),
    ownerSpaceId: uuid("owner_space_id").references(() => spaces.id, {
      onDelete: "cascade",
    }),
    // 自由添加（other）没有模板，所以可以是空的。还有类别在用的模板删不掉
    templateId: text("template_id").references(() => templates.id, {
      onDelete: "restrict",
    }),
    name: text("name").notNull(),
    // 表单和筛选栏里的先后
    sortOrder: integer("sort_order").notNull().default(0),
    // 用不上的可以收起来。藏在里面的藏品不受影响
    hidden: boolean("hidden").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // 同一个空间里名字不能重复，不分大小写
    uniqueIndex("categories_space_name_unique_idx").on(
      t.ownerSpaceId,
      sql`lower(${t.name})`,
    ),
    index("categories_order_idx").on(t.sortOrder),
  ],
);

/**
 * 作品：抽象的那个东西，比如一款游戏、一张专辑、一本书。
 */
export const works = pgTable(
  "works",
  {
    id: id(),
    // 归属的空间。留空表示公共目录：所有空间都能引用它，但没有哪个空间能改它或删它。
    ownerSpaceId: uuid("owner_space_id").references(() => spaces.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    // 按哪个模板记的。公共目录里的作品用的是自带的模板
    templateId: text("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "restrict" }),
    attributes: attributes(),
    // 中文名：标题是外文原名的作品（游戏是 LaunchBox 上的英文名）在中文里通行的名字，比如“侠盗猎车手5”。只有一个，没有就是空；
    // 挑中文名的只有游戏，书不记，唱片也不分中文名还是外文名（标题以外的叫法都是别名），这两类这里是空的。
    // 界面上写在标题下面（见 src/lib/catalog/names.ts 的 workNames），录入时的联想和书架上的搜索也按它找。
    chineseName: text("chinese_name"),
    // 别名：简称、另外的叫法，比如“GTA5”“GTA V”“超级马里奥兄弟”。中文名不在这里，在 chineseName。
    // 游戏的别名是人工核对出来的（catalog:aliases）；唱片的别名是按名下版本的标题、条目页上的“又名”算出来的——
    // 同一张专辑，各版本的标题有时写着不同的语言（见 src/lib/catalog/music-albums.ts 的 albumNames）；书现在没有。
    // 别名上不建索引：把数组拼成一串的 array_to_string 不是不可变的，进不了索引，查询时整张表扫一遍。
    // 七万多个作品、只在一个模板里找时全扫一遍大约四十毫秒（几乎全中的词接近六十毫秒），够快；
    // 真嫌慢了再给别名单独建一张表、加上索引
    aliases: text("aliases").array().notNull().default([]),
    // 中文名和别名是什么时候核对过的：空的是还没核对过，catalog:aliases 把它们列出来等着核对。
    // 只由 catalog:aliases --apply 写，写的时候记上这一笔；核对过、确认没有的也记上。
    // 这只是我们自己记的账：界面上不显示，导入和同步也不碰它（中文名不在来源的数据里）。
    aliasesCheckedAt: timestamp("aliases_checked_at", { mode: "date", withTimezone: true }),
    // 热度，比如豆瓣的评价人数、LaunchBox 的评分数。录入时联想用它把热门的排在前面。
    popularity: integer("popularity"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("works_owner_space_idx").on(t.ownerSpaceId),
    index("works_template_idx").on(t.templateId),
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
    // 取值见 src/lib/templates/registry.ts 里的 RELATION_TYPES。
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
    // 归属的空间，含义同 works.owner_space_id。公共目录里的版本是在公共作品下新增的。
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
 * 盒子：首页上的一个个盒子，比如“书”“游戏”，里面放着藏品。
 * 表和列的名字里还是 area（以前叫“展示区”），界面上叫盒子。
 * 哪些藏品放进哪个盒子、盒子里的先后、盒子本身的先后都由使用者自己定。
 */
export const areas = pgTable(
  "areas",
  {
    id: id(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // 盒子在首页上从上到下、从左到右的顺序
    sortOrder: integer("sort_order").notNull().default(0),
    // 盒里的藏品按什么排：manual 是手动拖出来的顺序，其余和搜索结果的排序一样，见 src/lib/areas/order.ts
    sort: text("sort").notNull().default("manual"),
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
    // 类别的编号，见 categories 表。自由添加的是 other
    category: text("category").notNull(),
    // 展示用的标题。有作品层时等于作品标题。
    title: text("title").notNull(),
    editionId: uuid("edition_id").references(() => editions.id, {
      onDelete: "set null",
    }),
    attributes: attributes(),
    // 属于哪个盒子。新录的藏品都必须在盒子里；为空的只有以前没装盒的旧藏品（首页的“未装盒”就是它们）。
    // 盒子删除前应用会先把里面的藏品挪走，这里的 set null 只是数据库层面的兜底，正常不会触发。
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "set null" }),
    // 在盒子里的位置，从 0 开始。没装盒时这个值没有意义。
    position: integer("position").notNull().default(0),
    // 以下为所有类别共通的信息。其中的标题、入手日期、失去日期、备注是每个模板都有的四个默认字段
    // （见 src/lib/templates/registry.ts 的 DEFAULT_FIELDS），不在模板的字段清单里，也删不掉、改不了。
    // 两个日期可以只写到年或者年月（2019、2019-10、2019-10-05），日期类型的列存不下前两种，所以按文字存；
    // 写法都是规范的，按字典序排先后大体就是从早到晚
    acquiredAt: text("acquired_at"),
    // 失去日期：不再拥有它的那一天，卖了、送人了、丢了、坏了都算。还留着的是空
    lostAt: text("lost_at"),
    // 备注：你手里这一份的价格、新旧、放在哪儿这些，都随意写在这儿，不另外分项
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
 * 标签：随意打的标记，比如“已读”“常听”，什么藏品都能打。
 * 同一个空间里名字不重复，不分大小写。没有藏品在用的标签会被删掉，所以这里只有正在用的。
 */
export const tags = pgTable(
  "tags",
  {
    id: id(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // 前面一列是空间，所以按空间列出全部标签也走这个索引
    uniqueIndex("tags_space_name_unique_idx").on(t.spaceId, sql`lower(${t.name})`),
  ],
);

/** 藏品和标签的对应关系。 */
export const itemTags = pgTable(
  "item_tags",
  {
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.itemId, t.tagId] }),
    // 按标签找藏品、找还有没有藏品在用这个标签
    index("item_tags_tag_idx").on(t.tagId),
  ],
);

/**
 * 图片：藏品照片、版本的官方封面。上传后先生成一行，保存藏品时再关联上去，
 * 所以两个归属可以同时为空（还没关联），但不能同时有多个。
 * 作品自己不存封面：封面是某一次发行的图，是版本层的资料。界面上给作品显示的图，取它最早的那个有封面的版本
 * （见 src/lib/items/queries.ts 的 coverEdition）。
 */
export const media = pgTable(
  "media",
  {
    id: id(),
    // 归属的空间。公共目录里的封面不归任何空间，是空。
    spaceId: uuid("space_id").references(() => spaces.id, {
      onDelete: "cascade",
    }),
    itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }),
    // 版本的官方封面，比如唱片的封面。每个版本最多一张。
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
    // 从外部下载的封面记下来源地址，以后可以重新下载。自己上传的没有。
    sourceUrl: text("source_url"),
    createdAt: createdAt(),
  },
  (t) => [
    index("media_item_idx").on(t.itemId),
    index("media_edition_idx").on(t.editionId),
    check(
      "media_single_owner_check",
      sql`num_nonnulls(${t.itemId}, ${t.editionId}) <= 1`,
    ),
  ],
);

/**
 * 外部编号：公共目录里的作品或版本在外部数据库里的编号，比如豆瓣的条目编号、
 * 书的 ISBN。同一个来源的同一个编号只对应一个作品或版本，
 * 所以重复导入时可以靠它认出已经导过的。
 */
export const externalIds = pgTable(
  "external_ids",
  {
    id: id(),
    // douban | douban-music | douban-album | isbn | launchbox
    // douban-album 是豆瓣的专辑编号，记在唱片的作品上：同一张专辑的几个条目（版本）归在它下面，没有编号的作品没有这一行
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    workId: uuid("work_id").references(() => works.id, { onDelete: "cascade" }),
    editionId: uuid("edition_id").references(() => editions.id, {
      onDelete: "cascade",
    }),
    // 从外部拿到的资料里，表单字段放不下的部分。刷新和以后补字段时用。
    raw: jsonb("raw")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    fetchedAt: timestamp("fetched_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("external_ids_source_external_unique_idx").on(
      t.source,
      t.externalId,
    ),
    index("external_ids_work_idx").on(t.workId),
    index("external_ids_edition_idx").on(t.editionId),
    check(
      "external_ids_single_owner_check",
      sql`num_nonnulls(${t.workId}, ${t.editionId}) = 1`,
    ),
  ],
);

export type Space = typeof spaces.$inferSelect;
export type Template = typeof templates.$inferSelect;
export type TemplateFields = typeof templateFields.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Work = typeof works.$inferSelect;
export type WorkRelation = typeof workRelations.$inferSelect;
export type Edition = typeof editions.$inferSelect;
export type Area = typeof areas.$inferSelect;
export type Item = typeof items.$inferSelect;
export type Tag = typeof tags.$inferSelect;
export type ItemTag = typeof itemTags.$inferSelect;
export type Media = typeof media.$inferSelect;
export type ExternalId = typeof externalIds.$inferSelect;
