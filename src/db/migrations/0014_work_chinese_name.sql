-- 作品的中文名：标题是外文原名的作品（游戏是 LaunchBox 上的英文名）在中文里通行的名字，只有一个。
-- 简称、另外的叫法（GTA5、超级马里奥兄弟）还是别名，留在 aliases 里。
ALTER TABLE "works" ADD COLUMN "chinese_name" text;--> statement-breakpoint
-- 现有的别名是按“第一个是中文名”记的：游戏作品的第一个别名里有汉字，就把它挪到中文名，剩下的留作别名。
-- 一个汉字都没有的（SSX 3、EA Sports FC 25）没有中文名，照旧都算别名。
-- 只拆游戏：书和唱片上早先导入时留下的几十个别名不动，照旧留在 aliases 里。
UPDATE "works"
SET "chinese_name" = "aliases"[1],
    "aliases" = "aliases"[2:]
WHERE "template_id" = 'game'
  AND cardinality("aliases") > 0
  AND "aliases"[1] ~ '[一-鿿]';
