-- 2026-12 书的出版年份改成出版日期（见 src/lib/templates/registry.ts 的 BUILT_IN.book）。
-- 以前只记年、记成数字（publishYear），豆瓣上写的月、日丢了；现在同入手日期一样可以只写到年、年月或者年月日（publishDate），
-- 唱片和游戏的发行日期也是这么记的。不改表结构：已有的年份照原样挪到新的键上，写成 2017 这样的文字。
-- 月、日要以后重读条目页才补得上（npm run catalog:books -- --refresh）。别的库上没有书的版本时什么都不变。
UPDATE "editions" "e"
SET "attributes" = ("e"."attributes" - 'publishYear') || jsonb_build_object('publishDate', "e"."attributes" ->> 'publishYear')
WHERE "e"."attributes" ? 'publishYear'
  AND EXISTS (SELECT 1 FROM "works" "w" WHERE "w"."id" = "e"."work_id" AND "w"."template_id" = 'book');
