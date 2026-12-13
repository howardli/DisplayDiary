// 给以前的图片补上卡片那一档（长边 640）。图片从四档存起（见 src/lib/images/config.ts 的 SIZE_LIMITS）以后，
// 新存进来的在 processImage 里就有了这一档；这里管的是那以前存下的。它们加上 card_key 这一栏的时候先指着中图
// （见 src/db/migrations/0031_media_card_key.sql），所以列表里的卡片取到的还是中图，一张多下三四倍。
// 做法是读出中图，压出卡片图写进存储，最后把 card_key 改过去：文件先落地，记录后改，中途断了顶多留下没人引用的文件。
//
// 用法：
//   npm run media:cards                 补
//   npm run media:cards -- --dry-run    只算有多少张，不动手
// 跑过迁移 0031 之后要跑一次。可以重复运行：补过的不会再算。
import { and, eq, gt, sql } from "drizzle-orm";
import { media } from "../src/db/schema.ts";
import { SIZE_LIMITS } from "../src/lib/images/config.ts";
import { cardTier, tierKey } from "../src/lib/images/pipeline.ts";
import { getStorage } from "../src/lib/storage/index.ts";
import { openDb } from "./lib/cli.mts";

const dryRun = process.argv.includes("--dry-run");
// 一次同时压几张。sharp 自己会用上好几个线程，这里不用开太多
const CONCURRENCY = 4;
// 中图比卡片图还大的才要补
const needsCard = and(
  eq(media.cardKey, media.mediumKey),
  // 库里记的宽高是最大那一档的：长边不到 640 的图，中图就是卡片图的大小
  gt(sql<number>`greatest(${media.width}, ${media.height})`, SIZE_LIMITS.card),
);

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

const { db, close } = openDb();
try {
  const rows = await db
    .select({ id: media.id, mediumKey: media.mediumKey })
    .from(media)
    .where(needsCard);
  const storage = getStorage();

  if (dryRun) {
    console.log(`有 ${rows.length} 张图片还没有卡片图。`);
    // 抽头几张看看中图在不在：一张都不在，多半是连错了库或者图片目录（DATA_DIR）
    const sample = await Promise.all(rows.slice(0, 20).map((row) => storage.get(row.mediumKey)));
    const missing = sample.filter((medium) => medium === null).length;
    if (missing) {
      console.warn(
        missing === sample.length
          ? "抽查的中图一张都找不到：多半是 DATA_DIR 不对，先别真跑。"
          : `抽查的 ${sample.length} 张里有 ${missing} 张找不到中图，这些到时候会跳过。`,
      );
    }
  } else {
    let taken = 0;
    let added = 0;
    const skipped: string[] = [];
    const worker = async () => {
      while (taken < rows.length) {
        const row = rows[taken];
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
          skipped.push(`${row.id}（${(error as Error).message}）`);
        }
        if (taken % 1000 === 0) console.log(`…… ${taken}/${rows.length}`);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    console.log(
      `给 ${rows.length - skipped.length} 张图片补上了卡片图，存储多了 ${mb(added)}。`,
    );
    if (skipped.length) {
      console.warn(`${skipped.length} 张没补上，再运行一次会重试它们。头几个：`);
      for (const line of skipped.slice(0, 5)) console.warn(`  ${line}`);
      process.exitCode = 1;
    }
  }
} finally {
  await close();
}
