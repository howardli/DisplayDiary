-- 2026-12 唱片改成“一个条目是一个版本，专辑才是作品”，和书、游戏一样（见 src/lib/catalog/store.ts 的 importMusic）。
-- 以前一个豆瓣条目就是一个作品，下面挂一个默认版本，条目编号和封面都挂在作品上。
-- 这里把条目编号挪到它的那个版本上，版本上再补一张封面。不改表结构；以后的导入直接这么写。
-- 作品上那张封面随后删掉：封面只属于版本（见迁移 0018）。
-- 同一张专辑并到一个作品下要用到归并的规则，不放在迁移里：npm run catalog:rebuild -- --apply（见 README）。
-- 每个作品挑它最早的那个公共版本。别的库上没有这样的作品时什么都不做；跑过一遍再跑也不会再动什么。

-- 一、还没有版本的先补一个（同迁移 0007）：条目编号挂在作品上、名下却没有公共目录里的版本的作品
INSERT INTO "editions" ("work_id", "owner_space_id", "attributes")
SELECT "x"."work_id", NULL, '{}'::jsonb
FROM "external_ids" "x"
WHERE "x"."source" = 'douban-music' AND "x"."work_id" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "editions" "e" WHERE "e"."work_id" = "x"."work_id" AND "e"."owner_space_id" IS NULL
  );--> statement-breakpoint

-- 二、条目编号挪到那个版本上
UPDATE "external_ids" "x"
SET "edition_id" = "pick"."id", "work_id" = NULL
FROM (
  SELECT DISTINCT ON ("e"."work_id") "e"."work_id", "e"."id"
  FROM "editions" "e"
  WHERE "e"."owner_space_id" IS NULL
  ORDER BY "e"."work_id", "e"."created_at", "e"."id"
) "pick"
WHERE "x"."source" = 'douban-music' AND "x"."work_id" = "pick"."work_id";--> statement-breakpoint

-- 三、版本上也有一张封面：照着作品上的封面复制一条挂在版本上的记录，文件不另外存，两条记录共用同一份。
-- 作品上那条随后由迁移 0018 删掉，文件留给版本上这条用。
-- 只看公共目录里的封面（不归任何空间、也不属于哪件藏品）；版本上已经有了的不重复建
INSERT INTO "media" ("edition_id", "work_id", "is_cover", "sort_order", "width", "height",
                     "original_key", "original_mime", "medium_key", "thumb_key", "bytes", "source_url")
SELECT "x"."edition_id", NULL, "m"."is_cover", "m"."sort_order", "m"."width", "m"."height",
       "m"."original_key", "m"."original_mime", "m"."medium_key", "m"."thumb_key", "m"."bytes", "m"."source_url"
FROM "external_ids" "x"
JOIN "editions" "e" ON "e"."id" = "x"."edition_id"
JOIN "media" "m" ON "m"."work_id" = "e"."work_id" AND "m"."space_id" IS NULL
WHERE "x"."source" = 'douban-music' AND "x"."edition_id" IS NOT NULL
  AND "m"."item_id" IS NULL AND "m"."edition_id" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "media" "own" WHERE "own"."edition_id" = "x"."edition_id" AND "own"."space_id" IS NULL
  );
