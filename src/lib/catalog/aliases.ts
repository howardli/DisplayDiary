// 别名清单：一个作品一行，“外文原名 = 中文名, 简称……”。目录里的游戏只有 LaunchBox 上的英文名，
// 中文名和简称记在 scripts/data/game-aliases.txt 里，导入时按外文原名对到作品上。
// 这里只把文字读成一个个作品和它的别名，不认作品、不写库，所以可以拿现成的文字来测。

/** 清单里的一行：一个作品和它的别名。先后照清单里的来，第一个是中文名。 */
export interface AliasEntry {
  title: string;
  aliases: string[];
}

/**
 * 读别名清单。每行“外文原名 = 中文名, 简称……”，等号和逗号用全角的也行；
 * [ 开头的分组标题、# 开头的注释和空行都不算。前后的空白去掉，重复的别名只留第一个。
 * 写错的行直接报错，并说是第几行：一条写错了，不该整份清单悄悄地不生效。
 */
export function parseAliases(text: string): AliasEntry[] {
  const entries: AliasEntry[] = [];
  // 作品名不分大小写 → 它在清单里的第几行，用来发现同一个作品写了两行
  const lineOf = new Map<string, number>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    // 从第一个等号分开，所以作品名里不能有等号
    const trimmed = raw.replace(/＝/g, "=").trim();
    if (!trimmed || trimmed.startsWith("[") || trimmed.startsWith("#")) return;

    const equals = trimmed.indexOf("=");
    if (equals === -1) throw new Error(`别名清单第 ${line} 行没有“=”：${trimmed}`);
    const title = trimmed.slice(0, equals).trim();
    if (!title) throw new Error(`别名清单第 ${line} 行等号前面没有写作品名`);
    const aliases: string[] = [];
    const seen = new Set<string>();
    for (const rawAlias of trimmed.slice(equals + 1).split(/[，,]/)) {
      const alias = rawAlias.trim();
      // 别名不分大小写，GTA5 和 gta5 是一个
      if (alias && !seen.has(alias.toLowerCase())) {
        seen.add(alias.toLowerCase());
        aliases.push(alias);
      }
    }
    if (aliases.length === 0)
      throw new Error(`别名清单第 ${line} 行“${title}”后面没有写别名`);

    const first = lineOf.get(title.toLowerCase());
    if (first !== undefined)
      throw new Error(`别名清单第 ${line} 行和第 ${first} 行是同一个作品：${title}`);
    lineOf.set(title.toLowerCase(), line);
    entries.push({ title, aliases });
  });
  return entries;
}

/**
 * 按作品找别名用的表。keyOf 说两个名字算不算同一个作品（见 titleKey）：清单里是照 LaunchBox 的原名写的，
 * 大小写、标点不必和库里的一模一样。按它对上了、却不是同一行的，多半是写重了，报错。
 */
export function aliasesBy(
  entries: readonly AliasEntry[],
  keyOf: (title: string) => string,
): Map<string, string[]> {
  const byKey = new Map<string, string[]>();
  const titleOf = new Map<string, string>();
  for (const { title, aliases } of entries) {
    const key = keyOf(title);
    if (byKey.has(key))
      throw new Error(`别名清单里“${titleOf.get(key)}”和“${title}”是同一个作品，写了两行`);
    byKey.set(key, aliases);
    titleOf.set(key, title);
  }
  return byKey;
}
