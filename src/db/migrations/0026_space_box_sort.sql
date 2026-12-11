-- 空间多一栏：首页的盒子按什么排。manual 是手动排出来的顺序（以前都是这样），其余见 src/lib/areas/order.ts。
ALTER TABLE "spaces" ADD COLUMN "box_sort" text DEFAULT 'manual' NOT NULL;