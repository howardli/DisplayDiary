-- 形态（实体/数字）从版本层挪到藏品层，公共目录和版本不再区分实体版与数字版。
-- 不改表结构，只搬迁数据：
-- 1. 现有藏品从所挂版本上继承形态到 items.attributes.format；
-- 2. 从所有 editions.attributes 里去掉 format 键（公共目录版本同步也会按新规矩不再写它）；
-- 3. 自己填的版本上单独挂着的数字版封面，若只对应一件且没照片的藏品，挪到这件藏品自己身上。

UPDATE "items" "i"
SET "attributes" = "i"."attributes" || jsonb_build_object('format', "e"."attributes" -> 'format')
FROM "editions" "e"
WHERE "i"."edition_id" = "e"."id"
  AND NOT ("i"."attributes" ? 'format')
  AND "e"."attributes" ->> 'format' IN ('physical', 'digital');--> statement-breakpoint

UPDATE "editions"
SET "attributes" = "attributes" - 'format'
WHERE "attributes" ? 'format';--> statement-breakpoint

UPDATE "media" "m"
SET "item_id" = (
      SELECT "i"."id" FROM "items" "i" WHERE "i"."edition_id" = "m"."edition_id" LIMIT 1
    ),
    "edition_id" = NULL,
    "is_cover" = true,
    "sort_order" = 0
FROM "editions" "e"
WHERE "m"."edition_id" = "e"."id"
  AND "e"."owner_space_id" IS NOT NULL
  AND "m"."item_id" IS NULL
  AND (SELECT count(*) FROM "items" "i" WHERE "i"."edition_id" = "e"."id") = 1
  AND NOT EXISTS (
    SELECT 1 FROM "media" "p"
    WHERE "p"."item_id" = (SELECT "i"."id" FROM "items" "i" WHERE "i"."edition_id" = "e"."id" LIMIT 1)
  );
