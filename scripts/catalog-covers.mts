// 公共目录里的封面只留中图和缩略图：把以前存下的原图删掉，腾出空间。
// 书、唱片、游戏都一样。目录里的封面是从豆瓣、LaunchBox 下载的，来源上的图多半比中图还小，
// 原图占八成空间，界面上却只看中图和缩略图（见 src/lib/images/pipeline.ts 的 keepOriginal）。
// 删法是先把“原图”一栏改成指向中图，再删原图的文件：中途断了顶多留下没人引用的文件，再运行一次就好。
// 改完以后取“原图”的地址照样打得开，交出来的是中图。
// 自己上传的照片不动，它们照旧三档都存。
//
// 用法：
//   npm run catalog:covers                 删掉目录里已有的原图
//   npm run catalog:covers -- --dry-run    只算有多少、能腾出多少空间，不动手
// 新导进来的封面本来就只有两档，不用管。可以重复运行：删过的不会再算。
import { and, eq, isNotNull, isNull, ne, or } from "drizzle-orm";
import { media } from "../src/db/schema.ts";
import { getStorage } from "../src/lib/storage/index.ts";
import { openDb } from "./lib/cli.mts";

const dryRun = process.argv.includes("--dry-run");

const gb = (bytes: number) => `${(bytes / 1073741824).toFixed(2)} GB`;

const { db, close } = openDb();
try {
  // 公共目录里的封面：不归任何空间，挂在作品或版本上。“原图”还单独是一个文件的才要管
  const rows = await db
    .select({
      id: media.id,
      originalKey: media.originalKey,
      mediumKey: media.mediumKey,
      bytes: media.bytes,
    })
    .from(media)
    .where(
      and(
        isNull(media.spaceId),
        or(isNotNull(media.workId), isNotNull(media.editionId)),
        ne(media.originalKey, media.mediumKey),
      ),
    );

  const storage = getStorage();
  let freed = 0;
  let missing = 0;
  for (const row of rows) {
    const medium = await storage.get(row.mediumKey);
    // 中图不在就别动原图，不然这张封面就彻底没了
    if (!medium) {
      missing++;
      console.warn(`找不到中图，没动：${row.id}`);
      continue;
    }
    if (dryRun) {
      freed += row.bytes;
      continue;
    }
    // 先改记录，再删文件
    await db
      .update(media)
      .set({ originalKey: row.mediumKey, originalMime: "image/webp", bytes: medium.length })
      .where(eq(media.id, row.id));
    await storage.delete(row.originalKey);
    freed += row.bytes;
  }

  console.log(
    dryRun
      ? `目录里有 ${rows.length} 张封面还存着原图${missing ? `（其中 ${missing} 张找不到中图，不会动）` : ""}，删掉能腾出 ${gb(freed)}。`
      : `处理了 ${rows.length} 张封面，腾出 ${gb(freed)}${missing ? `；${missing} 张找不到中图，没动` : ""}。`,
  );
} finally {
  await close();
}
