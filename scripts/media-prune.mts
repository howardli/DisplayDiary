// 删掉库里没有记录的图片文件。
// 图片的记录（media 表）删掉时，文件平时会跟着删；可迁移直接删记录时文件留了下来
// （见迁移 0018：挂在作品上的封面记录删了，封面只属于版本），删文件失败、写文件写到一半断了也会留下没人引用的文件。
// 它们不碍事，只是占地方。只动存储目录（DATA_DIR，默认 data/media）里、media 表的四个 key 都没引用到的图片文件。
//
// 用法：
//   npm run media:prune                 只算有多少、能腾出多少空间，不动手
//   npm run media:prune -- --apply      删掉
// 导入、同步、上传都不在跑的时候用：它们先写文件、后写记录，正在写的文件这会儿在库里还没有记录。
// 可以重复运行：清过的不会再算。
import { media } from "../src/db/schema.ts";
import { getStorage } from "../src/lib/storage/index.ts";
import { openDb } from "./lib/cli.mts";

const USAGE = "用法：npm run media:prune [-- --apply]     不带 --apply 是只算有多少，什么都不动";
const apply = process.argv.includes("--apply");
// 不认识的参数多半是写错了，别让人以为跑过了
if (process.argv.slice(2).some((arg) => arg !== "--apply")) {
  console.error(USAGE);
  process.exit(1);
}

// 存进来的图片文件的路径：图片编号/一档尺寸.扩展名（见 src/lib/images/pipeline.ts 的 storageKeys）。
// 别的不是图片的文件（系统自己放的 .DS_Store 这些）不认识，不动，只报个数
const IMAGE_KEY = /^[0-9a-f-]{36}\/(original|card|medium|thumb)\.\w+$/;
// 一次最多同时删这么多
const BATCH = 500;

const count = (n: number) => n.toLocaleString("zh-CN");
const gb = (bytes: number) => `${(bytes / 1073741824).toFixed(2)} GB`;

const { db, close } = openDb();
// 库里记着的全部文件
const referenced = async () => {
  const rows = await db
    .select({
      originalKey: media.originalKey,
      cardKey: media.cardKey,
      mediumKey: media.mediumKey,
      thumbKey: media.thumbKey,
    })
    .from(media);
  return new Set(
    rows.flatMap((row) => [row.originalKey, row.cardKey, row.mediumKey, row.thumbKey]),
  );
};
try {
  const used = await referenced();

  const storage = getStorage();
  const unreferenced: { key: string; size: number }[] = [];
  let kept = 0;
  let strangers = 0;
  for await (const file of storage.list()) {
    if (used.has(file.key)) kept++;
    else if (IMAGE_KEY.test(file.key)) unreferenced.push(file);
    else strangers++;
  }
  // 走一遍目录要一会儿：这期间要是新传了图片，文件已经在目录里，第一遍读库的时候它还没记上。
  // 删之前对着库再认一遍，别把它当成没人要的
  const current = await referenced();
  const orphans = unreferenced.filter((file) => !current.has(file.key));
  // 库里有记录的图片文件：走目录时就有记录的，加上走目录的这一会儿刚记上的
  const recorded = kept + (unreferenced.length - orphans.length);
  const bytes = orphans.reduce((sum, file) => sum + file.size, 0);

  if (orphans.length === 0) {
    console.log(
      `存储里 ${count(recorded)} 个图片文件，库里都有记录，没有要清的` +
        (strangers > 0 ? `；另有 ${count(strangers)} 个不是图片的文件，没动` : "") +
        "。",
    );
  } else if (!apply) {
    console.log(
      `存储里 ${count(recorded)} 个图片文件库里都有记录，${count(orphans.length)} 个没有记录，占 ${gb(bytes)}` +
        (strangers > 0 ? `；另有 ${count(strangers)} 个不是图片的文件，没动` : "") +
        "。\n以上只是演练，什么都没删。确认没有导入、同步、上传正在跑之后，加上 --apply 删掉：npm run media:prune -- --apply",
    );
  } else {
    let failed = 0;
    let freed = 0;
    for (let start = 0; start < orphans.length; start += BATCH) {
      const batch = orphans.slice(start, start + BATCH);
      const results = await Promise.allSettled(batch.map((file) => storage.delete(file.key)));
      results.forEach((result, index) => {
        if (result.status === "rejected") {
          failed++;
          console.error(`删除图片文件失败：${batch[index].key}`, result.reason);
        } else {
          freed += batch[index].size;
        }
      });
    }
    console.log(
      `删掉了 ${count(orphans.length - failed)} 个没有记录的图片文件，腾出 ${gb(freed)}` +
        (failed > 0 ? `；${count(failed)} 个没删掉，再运行一次` : "") +
        (strangers > 0 ? `；${count(strangers)} 个不是图片的文件没动` : "") +
        "。",
    );
  }
} finally {
  await close();
}
