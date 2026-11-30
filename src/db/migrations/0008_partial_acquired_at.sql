-- 入手日期可以只写到年或者年月（2019、2019-10、2019-10-05），日期类型的列存不下前两种，所以改成按文字存。
-- 已经记下的日子原样换成 2019-10-05 这样的写法。写法都是规范的，按字典序排先后大体就是从早到晚。
ALTER TABLE "items" ALTER COLUMN "acquired_at" SET DATA TYPE text USING to_char("acquired_at", 'YYYY-MM-DD');
