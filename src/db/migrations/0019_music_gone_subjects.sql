-- 2026-12 唱片有 7 个条目，条目页已经不在豆瓣上了（读的时候是 404）。它们是早先从榜单页上直接导进来的，
-- 只有榜单页上的资料：没有厂牌和条码，发行日期只有年份，也没有专辑编号。条目页不在了，这些以后也补不上，
-- 按“资料不全的就删掉”从目录里去掉。不改表结构，每个库里只有这几个条目里有的才动（测试库里没有，跑了也不变）。
-- 读过条目页的条目后来不在了的照样留着，它们的资料是全的。以后从榜单导入时，条目页打不开的直接跳过，不会再导进来。
-- 删掉的封面文件用 npm run media:prune -- --apply 清。
-- 有藏品指着它的版本的不删：删了版本，那件藏品就没有版本了。

-- 条目编号，后面写着是哪一张
CREATE TEMP TABLE "gone_subjects" ("subject_id" text);--> statement-breakpoint
INSERT INTO "gone_subjects" ("subject_id") VALUES
  ('1417415'),  -- 石头记（达明一派）
  ('2074189'),  -- 恋恋风尘电影原声带首部曲（陈明章）
  ('1417411'),  -- 意難平（达明一派）
  ('1394854'),  -- The Party（达明一派）
  ('1417416'),  -- 神經（达明一派）
  ('1758048'),  -- 万岁万岁万万岁！（达明一派）
  ('1417413');  -- 我等著你回來（达明一派）--> statement-breakpoint

-- 这些条目挂着的公共目录里的作品，名下的版本全是要删的条目、又没有藏品在用时，删掉作品：
-- 版本、封面记录和来源编号都挂在作品上，跟着一起删（外键是级联删除的）
DELETE FROM "works" "w"
USING "editions" "e"
JOIN "external_ids" "x" ON "x"."edition_id" = "e"."id" AND "x"."source" = 'douban-music'
JOIN "gone_subjects" "g" ON "g"."subject_id" = "x"."external_id"
WHERE "w"."id" = "e"."work_id"
  AND "w"."owner_space_id" IS NULL
  AND "w"."template_id" = 'music'
  AND NOT EXISTS (SELECT 1 FROM "items" "i" WHERE "i"."edition_id" = "e"."id")
  AND NOT EXISTS (
    SELECT 1
    FROM "editions" "other"
    WHERE "other"."work_id" = "w"."id"
      AND NOT EXISTS (
        SELECT 1
        FROM "external_ids" "y"
        JOIN "gone_subjects" "h" ON "h"."subject_id" = "y"."external_id"
        WHERE "y"."edition_id" = "other"."id" AND "y"."source" = 'douban-music'
      )
  );
