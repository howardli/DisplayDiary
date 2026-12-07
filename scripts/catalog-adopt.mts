// 把各空间自己录的、目录里其实已经有同一样东西的作品并到目录那样东西下。
// 手填保存时系统会先认一认这样东西在不在，认出来了就归到已有的下面；目录里新收录东西时也会顺手并
// （见 src/lib/catalog/adopt.ts）。这个脚本收的是以前攒下的：
//   npm run catalog:adopt                列出能并的，什么都不改
//   npm run catalog:adopt -- --apply     并过去
// 并过去是什么意思见 adopt.ts 的开头：对得上目录版本的换成目录版本，藏品的标题换成目录里那样东西的名字。
import { getStorage } from "../src/lib/storage/index.ts";
import { adoptLeftovers, listLeftovers } from "../src/lib/catalog/adopt.ts";
import { openDb } from "./lib/cli.mts";
import { BUILT_IN, type BuiltInTemplateId } from "../src/lib/templates/built-in.ts";

const USAGE = "用法：npm run catalog:adopt [-- --apply]\n     不带 --apply 是列出能并的，什么都不改";

const writing = process.argv.includes("--apply");
if (!writing && process.argv.length > 2) {
  console.error(`不认识的参数。\n${USAGE}`);
  process.exit(1);
}

const { db, close } = openDb();
try {
  if (!writing) {
    const leftovers = await listLeftovers(db);
    if (leftovers.length === 0) {
      console.log("没有自己录的、目录里其实已经有的东西。");
    } else {
      console.log(`自己录的、目录里其实已经有的东西 ${leftovers.length} 样。带上 --apply 并过去：\n`);
      for (const { own, twin } of leftovers) {
        const template = BUILT_IN[own.templateId as BuiltInTemplateId];
        console.log(`《${own.title}》 → 《${twin.title}》（${template.label}）`);
      }
    }
  } else {
    const adopted = await adoptLeftovers(db);
    // 换成目录版本的自己填的版本带着封面：记录已经删了，文件在这儿删
    const keys = [...new Set(adopted.doomed.flatMap((row) => [row.originalKey, row.mediumKey, row.thumbKey]))];
    await Promise.allSettled(keys.map((key) => getStorage().delete(key)));
    if (adopted.works === 0) {
      console.log("没有要并的，什么都没动。");
    } else {
      console.log(
        `并过去 ${adopted.works} 样东西，${adopted.items} 件藏品换成了目录里的版本。界面上已经生效，不用重新导入。`,
      );
    }
  }
} finally {
  await close();
}
