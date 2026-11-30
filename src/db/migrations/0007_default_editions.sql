-- 有作品就有版本：以前从豆瓣导进来的唱片只有作品、没有版本，录入时要先在它下面新增一个。
-- 现在作品没带版本信息时，下面有一个默认版本。这里给库里还没有版本的作品各补一个。
-- 默认版本和导入时建的一样：什么都不填，是实体还是数字留给录入的人自己选；
-- 归属跟着作品走，公共目录里的作品，版本也在公共目录里。
INSERT INTO "editions" ("work_id", "owner_space_id", "attributes")
SELECT
  "works"."id",
  "works"."owner_space_id",
  '{}'::jsonb
FROM "works"
WHERE NOT EXISTS (SELECT 1 FROM "editions" WHERE "editions"."work_id" = "works"."id");
