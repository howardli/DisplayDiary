-- 2026-12 目录里的书和唱片改成一条条目一个作品、一个版本（见 src/lib/catalog/store/subjects.ts）以后，
-- 以前并到一起的那几百个作品收一收：每个名下有好几个目录版本的书、唱片作品，只留豆瓣评价人数最多的那一条，
-- 当这个作品和它的版本；别的条目从目录里删掉。以后谁要用到被删的条目，再收录进来就是各成一个作品、一个版本。
-- 不改表结构，可以重复运行：收过一遍再跑什么都不动。
--
-- 留哪一条：评价人数（记在条目编号那一行的原始资料里，votes）最多的；一样多时留先导进来的。作品的标题换成这一条的。
-- 作品的基本信息、热度、别名还是按以前名下几个版本算的：跑一次 npm run catalog:rebuild -- --apply，换成这一条自己的。
-- 有藏品指着的条目不删：删了版本，那件藏品就没有版本了。这样的条目另成一个作品（同以后再收录进来的样子），藏品跟着它走。
-- 别人自己在这个作品下录的版本不动。游戏不在这儿：它们是按标题归成一个作品的，照旧。
-- 删掉的封面文件用 npm run media:prune -- --apply 清。

-- 名下不止一个目录版本的书、唱片作品，各留下哪一条。没有条目编号的版本（很早以前补的默认版本）排在最后
CREATE TEMP TABLE "split_keep" AS
SELECT DISTINCT ON ("e"."work_id")
  "e"."work_id",
  "e"."id" AS "edition_id",
  "x"."raw" ->> 'title' AS "title"
FROM "works" "w"
JOIN "editions" "e" ON "e"."work_id" = "w"."id" AND "e"."owner_space_id" IS NULL
LEFT JOIN "external_ids" "x" ON "x"."edition_id" = "e"."id" AND "x"."source" IN ('douban', 'douban-music')
WHERE "w"."owner_space_id" IS NULL
  AND "w"."template_id" IN ('book', 'music')
  AND (SELECT count(*) FROM "editions" "s" WHERE "s"."work_id" = "w"."id" AND "s"."owner_space_id" IS NULL) > 1
ORDER BY
  "e"."work_id",
  CASE WHEN jsonb_typeof("x"."raw" -> 'votes') IN ('number', 'numeric') THEN ("x"."raw" ->> 'votes')::numeric END DESC NULLS LAST,
  "e"."created_at",
  "e"."id";--> statement-breakpoint

-- 有藏品指着的别的条目：另成一个作品。资料先照原来的作品抄一份，标题是这一条的，热度是这一条的评价人数；
-- 基本信息和别名随后由 catalog:rebuild 按这一条重算
CREATE TEMP TABLE "split_out" AS
SELECT
  "e"."id" AS "edition_id",
  gen_random_uuid() AS "work_id",
  COALESCE("x"."raw" ->> 'title', "w"."title") AS "title",
  "w"."template_id",
  "w"."attributes",
  CASE
    WHEN jsonb_typeof("x"."raw" -> 'votes') IN ('number', 'numeric') AND ("x"."raw" ->> 'votes')::numeric > 0
      THEN ("x"."raw" ->> 'votes')::int
  END AS "popularity"
FROM "split_keep" "k"
JOIN "works" "w" ON "w"."id" = "k"."work_id"
JOIN "editions" "e" ON "e"."work_id" = "k"."work_id" AND "e"."owner_space_id" IS NULL AND "e"."id" <> "k"."edition_id"
LEFT JOIN "external_ids" "x" ON "x"."edition_id" = "e"."id" AND "x"."source" IN ('douban', 'douban-music')
WHERE EXISTS (SELECT 1 FROM "items" "i" WHERE "i"."edition_id" = "e"."id");--> statement-breakpoint

INSERT INTO "works" ("id", "title", "owner_space_id", "template_id", "attributes", "popularity")
SELECT "work_id", "title", NULL, "template_id", "attributes", "popularity"
FROM "split_out";--> statement-breakpoint

-- 版本挪到新的作品下。藏品指着的是版本，跟着走；标题换成新作品的
UPDATE "editions"
SET "work_id" = "split_out"."work_id"
FROM "split_out"
WHERE "editions"."id" = "split_out"."edition_id";--> statement-breakpoint

UPDATE "items"
SET "title" = "split_out"."title"
FROM "split_out"
WHERE "items"."edition_id" = "split_out"."edition_id" AND "items"."title" <> "split_out"."title";--> statement-breakpoint

-- 别的条目从目录里删掉。来源编号和封面记录都挂在版本上，跟着一起删（外键是级联删除的）
DELETE FROM "editions" "e"
USING "split_keep" "k"
WHERE "e"."work_id" = "k"."work_id"
  AND "e"."owner_space_id" IS NULL
  AND "e"."id" <> "k"."edition_id"
  AND NOT EXISTS (SELECT 1 FROM "items" "i" WHERE "i"."edition_id" = "e"."id");--> statement-breakpoint

-- 留下的作品的标题换成留下这一条的。名下藏品指着的是版本，标题等于作品的标题，跟着换
UPDATE "works" "w"
SET "title" = "k"."title"
FROM "split_keep" "k"
WHERE "w"."id" = "k"."work_id" AND "k"."title" IS NOT NULL AND "w"."title" <> "k"."title";--> statement-breakpoint

UPDATE "items" "i"
SET "title" = "w"."title"
FROM "editions" "e"
JOIN "works" "w" ON "w"."id" = "e"."work_id"
WHERE "e"."id" = "i"."edition_id"
  AND "i"."title" <> "w"."title"
  AND "w"."id" IN (SELECT "work_id" FROM "split_keep");
