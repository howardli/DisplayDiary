-- 2026-12 游戏的资料按新的规矩挪一挪（规矩在 src/lib/catalog/launchbox.ts），不改表结构。
-- 每个库里只有导进来的游戏才动，别的库上什么都不变。同步比对的也是这几样，挪过以后和新数据对得上，
-- 下一次同步不会再把八万多个版本报成“资料变了”。
--
-- 一、发行商从作品挪到版本上。LaunchBox 里每个平台的条目各有各的发行商（Pac-Man 在 FC 上是 Namcot，在 2600 上是 Atari），
--     以前记在作品上、只取评分数最多的那个条目的。书的出版社、唱片的厂牌一样是版本层的。每个版本自己的发行商在它的原始资料里。

-- 目录里的版本：发行商从它自己的原始资料里取
UPDATE "editions" "e"
SET "attributes" = "e"."attributes" || jsonb_build_object('publisher', "x"."raw" -> 'publisher')
FROM "external_ids" "x"
WHERE "x"."edition_id" = "e"."id"
  AND "x"."source" = 'launchbox'
  AND "e"."owner_space_id" IS NULL
  AND jsonb_typeof("x"."raw" -> 'publisher') = 'string'
  AND length(trim("x"."raw" ->> 'publisher')) > 0
  AND NOT ("e"."attributes" ? 'publisher');--> statement-breakpoint

-- 自己录的游戏作品上填过发行商的：名下只有一个版本、那个版本还没写发行商的，挪到那个版本上
UPDATE "editions" "e"
SET "attributes" = "e"."attributes" || jsonb_build_object('publisher', "w"."attributes" -> 'publisher')
FROM "works" "w"
WHERE "e"."work_id" = "w"."id"
  AND "w"."template_id" = 'game'
  AND "w"."owner_space_id" IS NOT NULL
  AND jsonb_typeof("w"."attributes" -> 'publisher') = 'string'
  AND length(trim("w"."attributes" ->> 'publisher')) > 0
  AND NOT ("e"."attributes" ? 'publisher')
  AND (SELECT count(*) FROM "editions" "every" WHERE "every"."work_id" = "w"."id") = 1;--> statement-breakpoint

-- 作品上不再有发行商。自己录的作品名下有好几个版本、不知道发行商说的是哪一个的，留着不动（模板里没有这个字段了，界面上不显示）
UPDATE "works" "w"
SET "attributes" = "attributes" - 'publisher'
WHERE "template_id" = 'game'
  AND "attributes" ? 'publisher'
  AND (
    "owner_space_id" IS NULL
    OR (
      "owner_space_id" IS NOT NULL
      AND (SELECT count(*) FROM "editions" "e" WHERE "e"."work_id" = "w"."id") = 1
      AND EXISTS (SELECT 1 FROM "editions" "e" WHERE "e"."work_id" = "w"."id" AND "e"."attributes" ? 'publisher')
    )
  );--> statement-breakpoint

-- 二、电脑上的条目不再写死成实体。LaunchBox 分不出 Windows、Mac 上的条目是零售的盒装还是数字版
--     （Windows 的条目多半还带着 Steam 的编号），形态留给录入的人选。主机和掌机上的照旧是实体。
UPDATE "editions" "e"
SET "attributes" = "e"."attributes" - 'format'
FROM "external_ids" "x"
WHERE "x"."edition_id" = "e"."id"
  AND "x"."source" = 'launchbox'
  AND "e"."owner_space_id" IS NULL
  AND "e"."attributes" ->> 'format' = 'physical'
  AND "x"."raw" ->> 'platform' IN ('Windows', 'Apple Mac OS');--> statement-breakpoint

-- 三、版本的原始资料里，用的那张封面是哪个地区，键名从 region 改成 coverRegion：
--     它不是版本的地区（一个平台是一个版本，不分地区），和模板里版本层的“地区”字段不是一回事。
UPDATE "external_ids"
SET "raw" = ("raw" - 'region') || jsonb_build_object('coverRegion', "raw" -> 'region')
WHERE "source" = 'launchbox'
  AND "edition_id" IS NOT NULL
  AND "raw" ? 'region';
