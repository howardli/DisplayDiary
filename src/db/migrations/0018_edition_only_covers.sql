-- 2026-12 封面只属于版本，作品自己不存封面（见 src/db/schema.ts 里 media 的注释）。
-- 封面是某一次发行的图，是版本层的资料；界面上给作品显示的图，取它最早的那个有封面的版本
-- （见 src/lib/items/queries.ts 的 coverEdition）。书本来就是这样的，这里让游戏、唱片和它一样。
-- 挂在作品上的封面都是导入时照着排头那个版本的封面另存的一份（游戏每个作品都多存一份）；录入时能换的是版本的封面和藏品的照片，
-- 没有谁自己上传过挂在作品上的封面。所以这里直接删掉这些记录，再把这一列去掉，以后也不可能再把封面挂到作品上。
-- 它们占着的文件没有记录引用了，用 npm run media:prune -- --apply 清掉（见 scripts/media-prune.mts）。
-- 别的库上没有挂在作品上的封面时只去掉这一列。

DELETE FROM "media" WHERE "work_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "media" DROP CONSTRAINT "media_single_owner_check";--> statement-breakpoint
ALTER TABLE "media" DROP CONSTRAINT "media_work_id_works_id_fk";--> statement-breakpoint
DROP INDEX "media_work_idx";--> statement-breakpoint
ALTER TABLE "media" DROP COLUMN "work_id";--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_single_owner_check" CHECK (num_nonnulls("media"."item_id", "media"."edition_id") <= 1);
