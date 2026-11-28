-- Custom SQL migration file, put your code below! --
-- 内置的类别：书籍、唱片、游戏，加上自由添加（other）。
-- 编号就是字段模板的名字，谁也不能改名或删除它们，只能藏起来或者挪位置。
INSERT INTO "categories" ("id", "template", "name", "sort_order") VALUES
  ('book', 'book', '书籍', 0),
  ('music', 'music', '唱片', 1),
  ('game', 'game', '游戏', 2),
  ('other', 'other', '其他', 3)
ON CONFLICT ("id") DO NOTHING;
