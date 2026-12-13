// 让卡片图这一档和规矩对上（见 src/lib/images/pipeline.ts 的 processImage）：卡片图只有自己上传的照片才有。
// - 以前上传的照片还没有这一档的，补上：读出中图，压出卡片图写进存储，最后把 card_key 改过去。
// - 目录里的封面（从豆瓣、LaunchBox 下载的）一直只存缩略图和中图，不存卡片图。曾经给它们补过卡片图的，撤掉：
//   先把 card_key 改回指着中图，再删卡片图的文件。
// 补的时候先写文件、后改记录，撤的时候先改记录、后删文件：中途断了顶多留下没人引用的文件（再运行一次，或者用
// media:prune 清掉），不会出现指着不存在文件的记录。
//
// 用法：
//   npm run media:cards                 补上该有的，撤掉不该有的
//   npm run media:cards -- --dry-run    只算各有多少张，不动手
// 可以重复运行：对上了的不会再算。
import { and, eq, gt, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { media } from "../src/db/schema.ts";
import { SIZE_LIMITS } from "../src/lib/images/config.ts";
import { cardTier, tierKey } from "../src/lib/images/pipeline.ts";
import { getStorage } from "../src/lib/storage/index.ts";
import { openDb } from "./lib/cli.mts";

const dryRun = process.argv.includes("--dry-run");
// 一次同时压几张。sharp 自己会用上好几个线程，这里不用开太多
const CONCURRENCY = 4;
// 改记录、删文件五百张一批
const BATCH = 500;
const count = (n: number) => n.toLocaleString("zh-CN");
const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

const { db, close } = openDb();
try {
  const storage = getStorage();
  // 该撤掉的：目录里的封面，卡片图还指着自己的文件
  const toRemove = await db
    .select({ id: media.id, cardKey: media.cardKey })
    .from(media)
    .where(and(isNull(media.spaceId), ne(media.cardKey, media.mediumKey)));
  // 该补的：以前上传的照片，长边超过 640，卡片图还指着中图
  const toAdd = await db
    .select({ id: media.id, mediumKey: media.mediumKey })
    .from(media)
    .where(
      and(
        isNotNull(media.spaceId),
        eq(media.cardKey, media.mediumKey),
        gt(sql<number>`greatest(${media.width}, ${media.height})`, SIZE_LIMITS.card),
      ),
    );

  if (dryRun) {
    console.log(
      `有 ${count(toRemove.length)} 张目录封面的卡片图要撤掉，有 ${count(toAdd.length)} 张以前上传的照片缺卡片图。`,
    );
    // 抽头几张看看中图在不在：一张都不在，多半是连错了库或者图片目录（DATA_DIR）
    const sample = await Promise.all(toAdd.slice(0, 20).map((row) => storage.get(row.mediumKey)));
    const missing = sample.filter((medium) => medium === null).length;
    if (missing) {
      console.warn(
        missing === sample.length
          ? "抽查的中图一张都找不到：多半是 DATA_DIR 不对，先别真跑。"
          : `抽查的 ${sample.length} 张里有 ${missing} 张找不到中图，这些到时候会跳过。`,
      );
    }
  } else {
    const skipped: string[] = [];

    // 撤掉封面的卡片图：先改记录，再删文件。五百张一批
    let removed = 0;
    for (let start = 0; start < toRemove.length; start += BATCH) {
      const batch = toRemove.slice(start, start + BATCH);
      try {
        await db
          .update(media)
          .set({ cardKey: media.mediumKey })
          .where(inArray(media.id, batch.map((row) => row.id)));
        // 只删卡片图自己那个路径上的文件：记录上要是写着别的路径，多半是哪里不对，不动它
        const stale = batch.filter((row) => row.cardKey === tierKey(row.id, "card"));
        const deleted = await Promise.allSettled(stale.map((row) => storage.delete(row.cardKey)));
        const failed = deleted.filter((result) => result.status === "rejected");
        // 记录已经改了，文件没删掉的只是没人引用的垃圾文件，media:prune 会清
        failed.forEach((result) => console.warn("删除卡片图文件失败（记录已改， media:prune 会清掉它）：", result.reason));
        removed += batch.length;
      } catch (error) {
        skipped.push(`第 ${start + 1} 到 ${start + batch.length} 张（撤掉卡片图：${(error as Error).message}）`);
      }
      if ((start + BATCH) % 10000 === 0) console.log(`…… 撤掉 ${Math.min(start + BATCH, toRemove.length)}/${toRemove.length}`);
    }
    if (toRemove.length) console.log(`撤掉了 ${count(removed)} 张目录封面的卡片图。`);

    // 给以前上传的照片补上卡片图：先写文件，后改记录
    let taken = 0;
    let added = 0;
    const worker = async () => {
      while (taken < toAdd.length) {
        const row = toAdd[taken];
        taken++;
        const key = tierKey(row.id, "card");
        try {
          const medium = await storage.get(row.mediumKey);
          // 中图不在就别动记录：卡片图接着用中图的地址，至少图还在
          if (!medium) {
            skipped.push(`${row.id}（找不到中图）`);
            continue;
          }
          const card = await cardTier(medium);
          await storage.put(key, card);
          await db.update(media).set({ cardKey: key }).where(eq(media.id, row.id));
          added += card.length;
        } catch (error) {
          skipped.push(`${row.id}（补卡片图：${(error as Error).message}）`);
        }
        if (taken % 1000 === 0) console.log(`…… ${taken}/${toAdd.length}`);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (toAdd.length) {
      console.log(`给 ${count(toAdd.length - skipped.length)} 张以前上传的照片补上了卡片图，存储多了 ${mb(added)}。`);
    }
    if (!toRemove.length && !toAdd.length) console.log("卡片图都对上了，什么都不用做。");

    if (skipped.length) {
      console.warn(`${skipped.length} 张没弄成，再运行一次会重试它们。头几个：`);
      for (const line of skipped.slice(0, 5)) console.warn(`  ${line}`);
      process.exitCode = 1;
    }
  }
} finally {
  await close();
}
