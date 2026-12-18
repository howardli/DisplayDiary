-- 自己建的类别能挑封面栏位的形状了（竖的、书、方）：挑的那个宽高比记在 template_fields 上，见 src/lib/templates/。
-- 空的是没挑过，按默认的 3:4 来。预制的类别（书籍、唱片、游戏）的形状写在代码里，不看这一列。
ALTER TABLE "template_fields" ADD COLUMN "slot" double precision;--> statement-breakpoint
