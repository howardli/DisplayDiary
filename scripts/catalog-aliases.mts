// 列出目录里还没核对过中文名的游戏作品，或者把核对过的结果写进目录。
// 中文名和别名是作品自己的资料，记在数据库里（works.chinese_name 只有一个，works.aliases 是简称、另外的叫法）；
// 核对过的那一笔也记在作品上（works.aliases_checked_at）：有中文名或别名的是“确认有”，两样都没有、核对过的是“确认没有”，
// 没核对过的才要核对。这一笔只是我们自己记的账：界面上不显示，导入和同步也不碰它（中文名不在来源的数据里）。
//
// 目录里新进了游戏就跑一次：
//   npm run catalog:aliases                     列出还没核对过中文名的作品（只读）
//   npm run catalog:aliases -- --apply <别名文件> [--without <名单>]
//     别名文件一行一个作品：“外文原名 = 中文名, 别名……”。第一个带汉字的是中文名，其余的是别名；一个带汉字的都没有就没有中文名。
//     写进去就是作品的中文名和别名，原来有的换掉；
//     名单一行一个作品名：核对过、确认没有的，只记核对过，名字不动。写到的都记上核对时间。
//     写完在界面上立刻生效，不用重新导入。目录里找不到的名字报出来，不算出错。只记“确认没有”时可以不给 --apply。
//   换了新库想恢复仓库里的备份（scripts/data/ 下那两份文件，别的脚本不读它们）：
//     npm run catalog:aliases -- --apply scripts/data/game-aliases.txt --without scripts/data/games-without-aliases.txt
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { and, eq, isNull, sql } from "drizzle-orm";
import { externalIds, works } from "../src/db/schema.ts";
import {
  aliasProgress,
  listedTitle,
  parseAliases,
  parseWithoutAliases,
  planApply,
  type AliasUpdate,
  type AliasWork,
} from "../src/lib/catalog/aliases.ts";
import { openDb, option } from "./lib/cli.mts";
import type { Db } from "./lib/import-works.mts";
import { titleKey } from "../src/lib/works/title-keys.ts";

const USAGE =
  "用法：npm run catalog:aliases [-- --apply <别名文件>] [--without <名单>]\n" +
  "     不带 --apply、--without 是列出还没核对过中文名的作品，什么都不改";

const applyPath = option("--apply");
const withoutPath = option("--without");
for (const path of [applyPath, withoutPath]) {
  if (path && !existsSync(path)) {
    console.error(`找不到 ${path}。\n${USAGE}`);
    process.exit(1);
  }
}
// 写错的行直接报错（见 parseAliases、parseWithoutAliases），先读出来再说
const aliasEntries = applyPath ? parseAliases(await readFile(applyPath, "utf8")) : [];
const without = withoutPath ? parseWithoutAliases(await readFile(withoutPath, "utf8")) : [];
const writing = applyPath !== undefined || withoutPath !== undefined;

// 一条语句里的参数不能太多，分批写（同 store/state.ts 的 refreshPopularity）
const BATCH = 5000;

/** 把 --apply 算出来的写进库：换成新的中文名和别名、记上核对时间。不经过 drizzle 的 set，更新时间不动。 */
async function writeAliases(db: Db, updates: readonly AliasUpdate[]): Promise<void> {
  // 键要和下面 jsonb_to_recordset 里的列名对得上，所以这里用数据库里的写法
  const named = updates.flatMap((update) =>
    update.names === null
      ? []
      : [{ id: update.workId, chinese_name: update.names.chineseName, aliases: update.names.aliases }],
  );
  const marked = updates.flatMap((update) =>
    update.names === null ? [{ id: update.workId }] : [],
  );
  await db.transaction(async (tx) => {
    for (let start = 0; start < named.length; start += BATCH) {
      await tx.execute(
        sql`update works set chinese_name = v.chinese_name, aliases = v.aliases, aliases_checked_at = now()
            from jsonb_to_recordset(${JSON.stringify(named.slice(start, start + BATCH))}::jsonb)
              as v(id uuid, chinese_name text, aliases text[])
            where works.id = v.id`,
      );
    }
    for (let start = 0; start < marked.length; start += BATCH) {
      await tx.execute(
        sql`update works set aliases_checked_at = now()
            from jsonb_to_recordset(${JSON.stringify(marked.slice(start, start + BATCH))}::jsonb) as v(id uuid)
            where works.id = v.id`,
      );
    }
  });
}

const names = (list: readonly string[]) => `${list.slice(0, 5).join("、")}${list.length > 5 ? " 等" : ""}`;

const { db, close } = openDb();
// 公共目录里来自 LaunchBox 的作品
let catalog: (AliasWork & { id: string })[];
try {
  catalog = await db
    .select({
      id: works.id,
      title: works.title,
      popularity: works.popularity,
      chineseName: works.chineseName,
      aliases: works.aliases,
      checkedAt: works.aliasesCheckedAt,
    })
    .from(works)
    .innerJoin(
      externalIds,
      and(eq(externalIds.workId, works.id), eq(externalIds.source, "launchbox")),
    )
    .where(isNull(works.ownerSpaceId));

  if (!writing) {
    const progress = aliasProgress(catalog);
    console.log(
      `目录里的游戏作品 ${catalog.length} 个：${progress.withNames} 个有中文名或别名，` +
        `${progress.confirmedNone} 个确认过没有，${progress.unchecked.length} 个还没核对过。`,
    );
    if (progress.unchecked.length > 0) {
      console.log(
        `\n还没核对过中文名的作品（${progress.unchecked.length} 个，热度高的在前，一行一个）。` +
          "核对完了把结果写成文件，用 --apply 写进去：\n",
      );
      for (const work of progress.unchecked) console.log(listedTitle(work.title));
    }
  } else {
    const plan = planApply(catalog, aliasEntries, without, titleKey);
    if (plan.missing.length > 0)
      console.warn(
        `有 ${plan.missing.length} 个名字在目录里找不到（LaunchBox 改了名字，或者写错了）：${names(plan.missing)}`,
      );
    if (plan.both.length > 0)
      console.warn(
        `有 ${plan.both.length} 个既有中文名或别名、又在“确认没有”的名单里。以清单为准：${names(plan.both)}`,
      );
    const named = plan.updates.filter((update) => update.names !== null).length;
    const marked = plan.updates.length - named;
    if (plan.updates.length === 0) {
      console.log("没有要对的作品，什么都没写。");
    } else {
      await writeAliases(db, plan.updates);
      console.log(
        `写进去了：${named} 个作品有了中文名或别名，${marked} 个记上核对过（确认没有）。界面上已经生效，不用重新导入。`,
      );
    }
    // 刚写过的都记上了核对时间，剩下的才是还没核对过的
    const written = new Set(plan.updates.map((update) => update.workId));
    const left = catalog.filter((work) => work.checkedAt === null && !written.has(work.id)).length;
    if (left > 0) console.log(`还有 ${left} 个作品没核对过。`);
  }
} finally {
  await close();
}
