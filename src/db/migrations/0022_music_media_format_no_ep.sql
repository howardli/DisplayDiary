-- 2026-12 唱片的媒体格式不再记 EP：EP 是专辑的类型，不是介质（它记在作品层的专辑类型上）。
-- CD 上的 EP 记 CD，什么介质都没写、只写了是 EP 的媒体格式留空（见 src/lib/catalog/douban-music.ts 的 musicMediaFormat）。
-- 不改表结构。目录里的版本不在这儿改：npm run catalog:rebuild -- --apply 按规则重算（同别的解析规则改了以后一样）。
-- 这里只管自己录的：媒体格式写着 EP 的去掉；作品上还没写专辑类型、名下只有这一个版本的，先把 EP 挪到专辑类型上，不丢掉它。
-- 别的库上没有这样的版本时什么都不变。

-- 先把是 EP 这件事挪到作品上：自己录的唱片作品，还没写专辑类型，名下只有一个版本，那个版本的媒体格式写着 EP
UPDATE "works" "w"
SET "attributes" = "attributes" || jsonb_build_object('albumType', 'ep')
WHERE "template_id" = 'music'
  AND "owner_space_id" IS NOT NULL
  AND coalesce("attributes" ->> 'albumType', '') = ''
  AND (SELECT count(*) FROM "editions" "e" WHERE "e"."work_id" = "w"."id") = 1
  AND EXISTS (
    SELECT 1 FROM "editions" "e"
    WHERE "e"."work_id" = "w"."id" AND "e"."attributes" ->> 'mediaFormat' = 'ep'
  );--> statement-breakpoint

-- 自己录的版本上，媒体格式里的 EP 去掉（模板的候选项里已经没有它了）
UPDATE "editions"
SET "attributes" = "attributes" - 'mediaFormat'
WHERE "attributes" ->> 'mediaFormat' = 'ep'
  AND "owner_space_id" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "works" "w" WHERE "w"."id" = "editions"."work_id" AND "w"."template_id" = 'music');
