-- 作品的中文名、别名是什么时候核对过的：空的是还没核对过，catalog:aliases 把它们列出来等着核对。
-- 这只是我们自己记的账，界面上不显示，导入和同步也不碰它。
ALTER TABLE "works" ADD COLUMN "aliases_checked_at" timestamp with time zone;--> statement-breakpoint
-- 现在目录里的游戏作品都已经核对过了：有中文名的别名录进了作品，确认没有的当时记在名单里。
-- 一并记上核对时间，下次只列出新进来的。自己录的作品、书和唱片没有这一说，不记。
UPDATE "works"
SET "aliases_checked_at" = now()
WHERE "owner_space_id" IS NULL
  AND EXISTS (SELECT 1 FROM "external_ids" WHERE "work_id" = "works"."id" AND "source" = 'launchbox');
