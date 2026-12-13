-- 图片多了一档“卡片图”：列表里的卡片用的，最长边 640（见 src/lib/images/config.ts）。
-- 以前存的图片还没有这一档：先让它们指到中图上（取这一档的地址照样打得开，交出来的是中图），
-- 之后跑一次 npm run media:cards 给它们补上（README 的“公共目录”一节里，迁移之后要跑的命令）。
ALTER TABLE "media" ADD COLUMN "card_key" text;--> statement-breakpoint
UPDATE "media" SET "card_key" = "medium_key";--> statement-breakpoint
ALTER TABLE "media" ALTER COLUMN "card_key" SET NOT NULL;
