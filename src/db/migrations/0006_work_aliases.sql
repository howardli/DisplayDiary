-- 作品的别名：中文名、简称这些。标题是外文原名，录入时的联想和书架上的搜索都按别名也找一遍，界面上显示在标题下面。
-- 别名上不建索引：把数组拼成一串的 array_to_string 不是不可变的，进不了索引。
ALTER TABLE "works" ADD COLUMN "aliases" text[] DEFAULT '{}' NOT NULL;