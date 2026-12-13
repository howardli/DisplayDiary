-- 作品搜索用的两个不可变函数：把标题、中文名、别名拼成规范化文本（折掉拉丁重音和撇号；compact 再去空白与常见标点），
-- 供下面两个 gin_trgm_ops 表达式索引与 src/lib/items/queries/search-sql.ts 共用。字符映射与 src/lib/items/search.ts 保持一致。
CREATE OR REPLACE FUNCTION work_search_text(title text, chinese_name text, aliases text[])
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
AS $$
  SELECT translate(
    lower(concat_ws(' ', title, chinese_name, array_to_string(coalesce(aliases, '{}'::text[]), ' '))),
    'àáâãäåāăąǎçćčđèéêëēĕìíîïīǐłñńòóôõöøōřśšùúûüūůǔýÿźżž''’',
    'aaaaaaaaaacccdeeeeeeiiiiiilnnooooooorssuuuuuuuyyzzz'
  );
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION work_search_compact(title text, chinese_name text, aliases text[])
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
AS $$
  SELECT translate(
    lower(concat_ws(' ', title, chinese_name, array_to_string(coalesce(aliases, '{}'::text[]), ' '))),
    E'àáâãäåāăąǎçćčđèéêëēĕìíîïīǐłñńòóôõöøōřśšùúûüūůǔýÿźżž''’ \t\n\r:-_：·•・—–～~!！?？,，。、()（）[]【】《》「」『』/／&＆+"“”.',
    'aaaaaaaaaacccdeeeeeeiiiiiilnnooooooorssuuuuuuuyyzzz'
  );
$$;--> statement-breakpoint
CREATE INDEX "works_search_text_trgm_idx" ON "works" USING gin (work_search_text("title", "chinese_name", "aliases") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "works_search_compact_trgm_idx" ON "works" USING gin (work_search_compact("title", "chinese_name", "aliases") gin_trgm_ops);