// 作品的中文名和别名：哪个是中文名、标题下面怎么显示。服务器查询、导入脚本和界面共用，
// 这里不认作品、不碰数据库，只认一串名字，所以可以拿现成的文字来测。
// 中文名记在 works.chinese_name 上，只有一个；简称、另外的叫法（GTA5、超级马里奥兄弟）是别名，记在 works.aliases 上。
// 挑中文名的只有游戏：别的叫法里带汉字的是中文名（见 splitNames）。唱片不分中文名还是外文名，除了标题别的叫法都是别名
// （见 src/lib/catalog/douban/music-release.ts 的 toMusicWork）；书现在没有。

/** 作品的名称：一个中文名（没有就是 null），和几个别名（没有就是空数组）。 */
export interface WorkNames {
  chineseName: string | null;
  aliases: string[];
}

/**
 * 名字里有没有汉字。中文名里多半有（“侠盗猎车手5”“超级马力欧3D世界”），简称里多半没有（GTA5、BotW）。
 * 汉字以外的字符（数字、拉丁字母、假名）不算，所以 SSX3、EAFC25 这样的缩写不算中文名。
 */
export const hasHan = (text: string): boolean => /\p{Script=Han}/u.test(text);

/**
 * 一串名字里哪个是中文名：第一个带汉字的。其余的照原来的先后都是别名，另一个中文叫法
 * （超级马力欧兄弟 / 超级马里奥兄弟）也算别名，因为中文名只有一个。一个带汉字的都没有就没有中文名。
 * 别名清单（catalog:aliases --apply）和界面用的都是这一条规矩；迁移 0014 把现有的别名拆开时按的也是它
 * （SQL 里写的是“游戏的第一个别名里有汉字”，现有的名字都是中文名写在最前面的，只有两条全是英文缩写的）。
 */
export function splitNames(names: readonly string[]): WorkNames {
  const index = names.findIndex(hasHan);
  return {
    chineseName: index === -1 ? null : names[index],
    aliases: names.filter((_, position) => position !== index),
  };
}

/** 标题下面显示的一行：中文名在前，别名跟在后面。什么都没有时是空数组。 */
export function workNames(work: WorkNames): string[] {
  return work.chineseName === null ? [...work.aliases] : [work.chineseName, ...work.aliases];
}
