-- 展示区多一个“按什么排”：manual 是手动拖出来的顺序（以前的都是这样），其余和搜索结果的排序一样。
ALTER TABLE "areas" ADD COLUMN "sort" text DEFAULT 'manual' NOT NULL;