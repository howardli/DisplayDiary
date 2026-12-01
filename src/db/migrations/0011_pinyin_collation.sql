-- 按名称排序用的排序规则。数据库默认是按字符编码排的（一、丁、三、乐、红、重、龍），没人看得懂；
-- 这里用自带的 ICU 建一个按拼音的：数字和符号在前，然后是中文，按拼音；再是英文，按字母、不分大小写；
-- 最后是别的文字。多音字按最常用的读法（重庆 → chóng，乐高 → lè）。
-- 查询里写 collate "pinyin" 就用它，见 src/lib/items/queries.ts 的 byTitle。
CREATE COLLATION "pinyin" (provider = icu, locale = 'zh-Hans-u-co-pinyin', deterministic = true);
