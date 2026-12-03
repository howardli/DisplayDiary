-- 价格、来源、存放位置不再各占一项，连同成色、签名或题词、兑换码、内含物、碟片和封套成色、购买的商店、账号、
-- 自己补充的信息，都并进备注，想怎么写就怎么写（见 src/lib/templates/registry.ts 的 DEFAULT_FIELDS）。
-- 已经填了的丢不得：一件藏品里原来填了什么，一条一行、照当时的叫法写在备注的最前面，原来写的备注跟在后面。
-- 藏品层 attributes 里自带的那些字段同时清掉；自己加的字段（键是 f_ 开头的）不动。
-- 自由添加的藏品把扫到的条码记成一条“条码”补充信息，它不是写给人看的，挪到 attributes 的 barcode 上
-- （见 src/lib/barcode/resolve.ts），不并进备注。
-- 每一项没填的都是 NULL，concat_ws 会跳过它。
-- attributes->>'…' 接在 || 后面时要加括号：两个运算符优先级相同、从左往右算，不加会先去拼接 jsonb。
UPDATE "items"
SET
  "notes" = concat_ws(E'\n',
    -- 藏品层自带的字段。候选项照当时的叫法写，自己填的照原样
    CASE WHEN NULLIF("items"."attributes"->>'condition', '') IS NOT NULL
      THEN '成色：' || (CASE "items"."attributes"->>'condition'
        WHEN 'sealed' THEN '全新未拆' WHEN 'like_new' THEN '近全新' WHEN 'very_good' THEN '轻微使用痕迹'
        WHEN 'good' THEN '明显使用痕迹' WHEN 'poor' THEN '有缺损' ELSE "items"."attributes"->>'condition' END) END,
    CASE WHEN NULLIF("items"."attributes"->>'signed', '') IS NOT NULL
      THEN '签名或题词：' || (CASE "items"."attributes"->>'signed'
        WHEN 'yes' THEN '有' WHEN 'no' THEN '无' ELSE "items"."attributes"->>'signed' END) END,
    CASE "items"."attributes"->>'codesUnused' WHEN 'true' THEN '兑换码未使用：是' WHEN 'false' THEN '兑换码未使用：否' END,
    CASE WHEN NULLIF("items"."attributes"->>'contents', '') IS NOT NULL
      THEN '内含物：' || ("items"."attributes"->>'contents') END,
    CASE WHEN NULLIF("items"."attributes"->>'discCondition', '') IS NOT NULL
      THEN '碟片成色：' || (CASE "items"."attributes"->>'discCondition'
        WHEN 'sealed' THEN '全新未拆' WHEN 'nm' THEN 'NM 近全新' WHEN 'vgplus' THEN 'VG+' WHEN 'vg' THEN 'VG'
        WHEN 'g' THEN 'G 及以下' ELSE "items"."attributes"->>'discCondition' END) END,
    CASE WHEN NULLIF("items"."attributes"->>'sleeveCondition', '') IS NOT NULL
      THEN '封套成色：' || (CASE "items"."attributes"->>'sleeveCondition'
        WHEN 'sealed' THEN '全新未拆' WHEN 'nm' THEN 'NM 近全新' WHEN 'vgplus' THEN 'VG+' WHEN 'vg' THEN 'VG'
        WHEN 'g' THEN 'G 及以下' ELSE "items"."attributes"->>'sleeveCondition' END) END,
    CASE WHEN NULLIF("items"."attributes"->>'store', '') IS NOT NULL
      THEN '购买的商店：' || (CASE "items"."attributes"->>'store'
        WHEN 'steam' THEN 'Steam' WHEN 'epic' THEN 'Epic' WHEN 'gog' THEN 'GOG' WHEN 'xbox' THEN 'Xbox / 微软商店'
        WHEN 'psn' THEN 'PlayStation Store' WHEN 'eshop' THEN 'Nintendo eShop' WHEN 'app-store' THEN 'App Store'
        WHEN 'google-play' THEN 'Google Play' WHEN 'kindle' THEN 'Kindle' WHEN 'apple-books' THEN 'Apple Books'
        WHEN 'weread' THEN '微信读书' WHEN 'apple-music' THEN 'Apple Music' WHEN 'netease-music' THEN '网易云音乐'
        WHEN 'qq-music' THEN 'QQ 音乐' ELSE "items"."attributes"->>'store' END) END,
    CASE WHEN NULLIF("items"."attributes"->>'account', '') IS NOT NULL
      THEN '账号：' || ("items"."attributes"->>'account') END,
    -- 自己补充的信息，一行一条“名称：内容”
    (SELECT string_agg(concat_ws('：', NULLIF("row"->>'name', ''), "row"->>'value'), E'\n' ORDER BY "ord")
     FROM jsonb_array_elements("items"."attributes"->'custom') WITH ORDINALITY AS "t"("row", "ord")
     WHERE "row"->>'name' IS DISTINCT FROM '条码'),
    -- 价格原来存的是最小货币单位（分），这里换回平时写的样子；日元没有“分”
    CASE WHEN "items"."price" IS NOT NULL
      THEN '价格：' || (CASE "items"."currency"
        WHEN 'CNY' THEN '¥' WHEN 'JPY' THEN '¥' WHEN 'USD' THEN '$' WHEN 'EUR' THEN '€' WHEN 'GBP' THEN '£'
        WHEN 'HKD' THEN 'HK$' WHEN 'TWD' THEN 'NT$' ELSE "items"."currency" END) || ' ' ||
        (CASE WHEN "items"."currency" = 'JPY' THEN "items"."price"::text
              ELSE rtrim(rtrim(("items"."price"::numeric / 100)::text, '0'), '.') END) END,
    CASE WHEN NULLIF("items"."source", '') IS NOT NULL THEN '来源：' || "items"."source" END,
    CASE WHEN NULLIF("items"."location", '') IS NOT NULL THEN '存放位置：' || "items"."location" END,
    -- 原来写的备注跟在后面
    "items"."notes"),
  -- 自己加的字段（键是 f_ 开头的）留着不动
  "attributes" = ("items"."attributes" - 'condition' - 'signed' - 'codesUnused' - 'contents'
                                       - 'discCondition' - 'sleeveCondition' - 'store' - 'account' - 'custom')
    || coalesce((SELECT jsonb_build_object('barcode', "row"->>'value')
                 FROM jsonb_array_elements("items"."attributes"->'custom') AS "row"
                 WHERE "row"->>'name' = '条码' LIMIT 1), '{}'::jsonb)
WHERE "items"."price" IS NOT NULL
   OR NULLIF("items"."source", '') IS NOT NULL
   OR NULLIF("items"."location", '') IS NOT NULL
   OR "items"."attributes"->'condition' IS NOT NULL
   OR "items"."attributes"->'signed' IS NOT NULL
   OR "items"."attributes"->'codesUnused' IS NOT NULL
   OR "items"."attributes"->'contents' IS NOT NULL
   OR "items"."attributes"->'discCondition' IS NOT NULL
   OR "items"."attributes"->'sleeveCondition' IS NOT NULL
   OR "items"."attributes"->'store' IS NOT NULL
   OR "items"."attributes"->'account' IS NOT NULL
   OR "items"."attributes"->'custom' IS NOT NULL;--> statement-breakpoint
ALTER TABLE "items" DROP COLUMN "price";--> statement-breakpoint
ALTER TABLE "items" DROP COLUMN "currency";--> statement-breakpoint
ALTER TABLE "items" DROP COLUMN "source";--> statement-breakpoint
ALTER TABLE "items" DROP COLUMN "location";
