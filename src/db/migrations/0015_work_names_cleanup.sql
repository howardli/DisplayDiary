-- 2026-12 核对目录里的数据时查出来的几处错，都是以前写数据时留下的，不改表结构。
-- 日期的几种写法（2004、2009-03-24、2005年9月、2005年9月24日）在下面几处要用，写成不留可选部分的几个样子：
-- 数据库的正则里，后面带 ? 的括号里再有汉字时对不上（“年”在后半截的那些写法）。

-- 一、书和唱片上错写的游戏别名。
-- 中文名和别名只有游戏才有：LaunchBox 上是英文原名，用 catalog:aliases --apply 补。以前把游戏的别名清单写进库里时是按标题对的，
-- 同名的书和唱片也被对上了，Lady GaGa 的《Just Dance》下面挂着“舞力全开”。把不是游戏的作品上的名字清掉。
UPDATE "works"
SET "chinese_name" = NULL, "aliases" = '{}'::text[]
WHERE "template_id" <> 'game'
  AND ("chinese_name" IS NOT NULL OR cardinality("aliases") > 0);--> statement-breakpoint

-- 二、豆瓣唱片。榜单页上每一行是“表演者 / 发行时间 / 专辑类型 / 介质 / 流派”，以前解析时见斜杠就切，有三处会切错。
-- 解析已经改了（见 src/lib/catalog/douban-music.ts 的 splitMusicInfo），这里把库里已有的改过来。

-- 1. 没有表演者的（合辑、原声带）那一行直接从日期开始，日期被记成了艺术家。改回没有艺术家，日期记到发行时间上。
--    开头是日期、后面还有一个日期的不算，那多半是乐团的名字（1976 的《方向感》）。
UPDATE "works"
SET "attributes" = "attributes" - 'artist'
WHERE "template_id" = 'music'
  AND "attributes"->>'artist' ~ '^\d{4}$|^\d{4}[-/.]\d{1,2}$|^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$|^\d{4}年$|^\d{4}年\d{1,2}月$|^\d{4}年\d{1,2}月\d{1,2}日?$'
  AND EXISTS (
    SELECT 1 FROM "external_ids" x
    WHERE x."work_id" = "works"."id" AND x."source" = 'douban-music'
      AND x."raw"->'releaseDate' = 'null'::jsonb
      AND x."raw"->>'artist' = "works"."attributes"->>'artist'
  );--> statement-breakpoint
UPDATE "external_ids"
SET "raw" = "raw" || jsonb_build_object('artist', NULL, 'releaseDate', "raw"->'artist')
WHERE "source" = 'douban-music'
  AND jsonb_typeof("raw"->'artist') = 'string'
  AND "raw"->>'artist' ~ '^\d{4}$|^\d{4}[-/.]\d{1,2}$|^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$|^\d{4}年$|^\d{4}年\d{1,2}月$|^\d{4}年\d{1,2}月\d{1,2}日?$'
  AND "raw"->'releaseDate' = 'null'::jsonb;--> statement-breakpoint

-- 2. 乐团的名字里带着斜杠（AC/DC），被当成了分隔符：艺术家记成了 AC，DC 跑到了说明的最前面。库里只有这一个乐团。
--    《Highway to Hell》的艺术家是从条目页读的、是对的，可说明还是榜单页切错的那个，开头多着一个 DC。
UPDATE "works"
SET "attributes" = jsonb_set("attributes", '{artist}', '"AC/DC"'::jsonb)
WHERE "attributes"->>'artist' = 'AC'
  AND EXISTS (
    SELECT 1 FROM "external_ids" x
    WHERE x."work_id" = "works"."id" AND x."source" = 'douban-music'
      AND x."raw"->'descriptors'->>0 = 'DC'
  );--> statement-breakpoint
UPDATE "external_ids"
SET "raw" = jsonb_set(
  jsonb_set("raw", '{artist}', '"AC/DC"'::jsonb),
  '{descriptors}',
  ("raw"->'descriptors') - 0
)
WHERE "source" = 'douban-music'
  AND "raw"->>'artist' IN ('AC', 'AC/DC')
  AND "raw"->'descriptors'->>0 = 'DC';--> statement-breakpoint

-- 3. 流派自己带着斜杠（放克/灵歌/R&B），也被切开：前两截留在了说明的最后，最后一截当成了流派。
--    贴条目链接收录的几张，流派是从条目页读的、是对的，可说明里还是留着那两截。
UPDATE "external_ids"
SET "raw" = jsonb_set(
  jsonb_set("raw", '{genre}', '"放克/灵歌/R&B"'::jsonb),
  '{descriptors}',
  ("raw"->'descriptors') - (jsonb_array_length("raw"->'descriptors') - 1)
                      - (jsonb_array_length("raw"->'descriptors') - 2)
)
WHERE "source" = 'douban-music'
  AND "raw"->>'genre' IN ('R&B', '放克/灵歌/R&B')
  AND "raw"->'descriptors'->>-1 = '灵歌'
  AND "raw"->'descriptors'->>-2 = '放克';--> statement-breakpoint
UPDATE "external_ids"
SET "raw" = jsonb_set(
  jsonb_set("raw", '{genre}', '"Funk/Soul/R&B"'::jsonb),
  '{descriptors}',
  ("raw"->'descriptors') - (jsonb_array_length("raw"->'descriptors') - 1)
                      - (jsonb_array_length("raw"->'descriptors') - 2)
)
WHERE "source" = 'douban-music'
  AND "raw"->>'genre' = 'R&B'
  AND "raw"->'descriptors'->>-1 = 'Soul'
  AND "raw"->'descriptors'->>-2 = 'Funk';--> statement-breakpoint

-- 4. 发行日期被留在了说明的最前面：以前解析只认到“日”为止的写法，“2005年9月”“1999年”这样的被留在了说明里（解析已经改了）；
--    AC/DC 那几张去掉 DC 以后，后面的日期也露了出来。
--    发行时间空着的，把它挪过去；发行时间已经有了、就是这个日期的，只把它从说明里去掉。
WITH "stuck" AS (
  SELECT "id",
         "raw"->'descriptors'->>0 AS "date",
         "raw"->'releaseDate' AS "releaseDate"
  FROM "external_ids"
  WHERE "source" = 'douban-music'
    AND jsonb_typeof("raw"->'descriptors') = 'array'
    AND ("raw"->'descriptors'->>0) ~ '^\d{4}$|^\d{4}[-/.]\d{1,2}$|^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$|^\d{4}年$|^\d{4}年\d{1,2}月$|^\d{4}年\d{1,2}月\d{1,2}日?$'
)
UPDATE "external_ids" x
SET "raw" = jsonb_set(
      jsonb_set("raw", '{descriptors}', ("raw"->'descriptors') - 0),
      '{releaseDate}',
      CASE WHEN stuck."releaseDate" = 'null'::jsonb THEN to_jsonb(stuck."date") ELSE "raw"->'releaseDate' END
    )
FROM stuck
WHERE x."id" = stuck."id"
  AND (stuck."releaseDate" = 'null'::jsonb OR stuck."releaseDate" = to_jsonb(stuck."date"));--> statement-breakpoint

-- 三、书里三个空壳作品。最早一版导入只从榜单上读了书名和评价人数，后来按条目页重新导入时，没有作者的对不上，
-- 《一千零一夜》《论语》《父与子全集》于是各有两个作品，一个是正经的，一个是空壳：没有作者、没有豆瓣编号、没有 ISBN、没有封面，
-- 也没有藏品在用。删掉空壳。条件写得很严：公共目录里的书或唱片，作品上什么都没填、没有外部编号和封面，名下的版本也都是空的。
DELETE FROM "works" w
WHERE w."owner_space_id" IS NULL
  AND w."template_id" IN ('book', 'music')
  AND w."attributes" = '{}'::jsonb
  AND w."chinese_name" IS NULL
  AND cardinality(w."aliases") = 0
  AND NOT EXISTS (SELECT 1 FROM "external_ids" x WHERE x."work_id" = w."id")
  AND NOT EXISTS (SELECT 1 FROM "media" m WHERE m."work_id" = w."id")
  AND NOT EXISTS (
    SELECT 1 FROM "editions" e
    WHERE e."work_id" = w."id"
      AND (
        e."attributes" <> '{}'::jsonb
        OR EXISTS (SELECT 1 FROM "items" i WHERE i."edition_id" = e."id")
        OR EXISTS (SELECT 1 FROM "external_ids" x WHERE x."edition_id" = e."id")
        OR EXISTS (SELECT 1 FROM "media" m WHERE m."edition_id" = e."id")
      )
  );
