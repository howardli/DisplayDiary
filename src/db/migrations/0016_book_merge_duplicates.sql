-- 2026-12 同一本书在公共目录里分成了两个作品：豆瓣上同一个作者的写法不一样，导入时按“书名、作者都一样”找已有的作品，没对上。
-- 只差国别标记的已经写进导入和 catalog:rebuild 的规则里（见 src/lib/catalog/douban.ts 的 authorKey）；
-- 这里是名字本身写得不一样的 12 组，逐组看过都是同一本书，一次性并掉。不改表结构。
-- 每个库里只有这 12 组里有的才动，别的（比如测试库）跑了也不变。
-- 留下热度最大的那个作品（它的书名、作者、版本都不动），别的并进来：
-- 版本挪过去，藏品指着的是版本、跟着走，标题换成留下来的那个作品的；热度取两个里大的；腾空的作品删掉。

-- 逐组核对过的 12 组。书名、作者的写法照豆瓣条目页上原来的样子
CREATE TEMP TABLE "book_merges" ("title" text, "keep_author" text, "gone_author" text);--> statement-breakpoint
INSERT INTO "book_merges" ("title", "keep_author", "gone_author") VALUES
  ('卡拉马佐夫兄弟', '[俄]陀思妥耶夫斯基', '[俄] 费奥多尔·陀思妥耶夫斯基'),
  ('窗边的小豆豆', '[日] 黑柳彻子', '[日] 黑柳彻子 著、岩崎千弘 图'),
  ('面纱', '[英] W.萨默塞特·毛姆', '[英] 威廉·萨默塞特·毛姆'),
  ('飞鸟集', '[印] 罗宾德拉纳德·泰戈尔', '泰戈尔'),
  ('象棋的故事', '[奥] 斯蒂芬·茨威格', '(奥）斯特凡·茨威格、[奥] 斯特凡·茨威格'),
  ('你一生的故事', '[美] 特德·姜', '[美] 特德·蒋'),
  ('给青年诗人的信', '[奥] 里尔克', '[奥] 莱内·马利亚·里尔克'),
  ('傲慢与偏见', '[英] 奥斯丁', '[英国] 简·奥斯丁'),
  ('上学记', '何兆武 口述、文靖 撰写', '何兆武（口述）、文靖'),
  ('海底两万里', '[法国] 儒尔·凡尔纳', '(法)儒勒﹒凡尔纳'),
  ('第二性', '[法] 西蒙娜·德·波伏瓦', '[法] 西蒙﹒波伏娃(Simone de Beauvoir)、[法] 西蒙娜·德·波伏娃'),
  ('香水', '[德] 帕·聚斯金德', '[德] 帕特里克·聚斯金德');--> statement-breakpoint

-- 一、版本挪到留下来的作品下。两边都在公共目录里才动
UPDATE "editions"
SET "work_id" = "keep"."id"
FROM "book_merges" "m"
JOIN "works" "keep"
  ON "keep"."owner_space_id" IS NULL AND "keep"."template_id" = 'book'
  AND "keep"."title" = "m"."title" AND "keep"."attributes"->>'author' = "m"."keep_author"
JOIN "works" "gone"
  ON "gone"."owner_space_id" IS NULL AND "gone"."template_id" = 'book'
  AND "gone"."title" = "m"."title" AND "gone"."attributes"->>'author' = "m"."gone_author"
WHERE "editions"."work_id" = "gone"."id";--> statement-breakpoint

-- 二、热度取两个里大的（同 importBook 给已有的作品挂版本时的规矩）
UPDATE "works" "keep"
SET "popularity" = GREATEST(COALESCE("keep"."popularity", 0), COALESCE("gone"."popularity", 0))
FROM "book_merges" "m"
JOIN "works" "gone"
  ON "gone"."owner_space_id" IS NULL AND "gone"."template_id" = 'book'
  AND "gone"."title" = "m"."title" AND "gone"."attributes"->>'author' = "m"."gone_author"
WHERE "keep"."owner_space_id" IS NULL AND "keep"."template_id" = 'book'
  AND "keep"."title" = "m"."title" AND "keep"."attributes"->>'author' = "m"."keep_author";--> statement-breakpoint

-- 三、这个作品名下版本上的藏品，标题跟着公共目录里的作品走
UPDATE "items"
SET "title" = "keep"."title"
FROM "works" "keep"
JOIN "editions" ON "editions"."work_id" = "keep"."id"
JOIN "book_merges" "m"
  ON "keep"."owner_space_id" IS NULL AND "keep"."template_id" = 'book'
  AND "keep"."title" = "m"."title" AND "keep"."attributes"->>'author' = "m"."keep_author"
WHERE "items"."edition_id" = "editions"."id" AND "items"."title" <> "keep"."title";--> statement-breakpoint

-- 四、腾空的作品删掉。还有版本的不删（上面没挪成的话）
DELETE FROM "works" "gone"
USING "book_merges" "m"
WHERE "gone"."owner_space_id" IS NULL AND "gone"."template_id" = 'book'
  AND "gone"."title" = "m"."title" AND "gone"."attributes"->>'author' = "m"."gone_author"
  AND NOT EXISTS (SELECT 1 FROM "editions" WHERE "editions"."work_id" = "gone"."id");--> statement-breakpoint

DROP TABLE "book_merges";
