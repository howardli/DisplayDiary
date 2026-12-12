// 别名清单：一个作品一行，“外文原名 = 中文名, 别名……”。目录里的游戏只有 LaunchBox 上的英文名，
// 中文名和别名是目录自己的资料，记在作品上（数据库里的 works.chinese_name 和 works.aliases），用 catalog:aliases --apply 写进去；
// 清单只是写给那个命令看的文件。这里只把文字读成一个个作品和它的名字，不认作品、不写库，所以可以拿现成的文字来测。
import { splitNames, type WorkNames } from "../works/names.ts";

/** 清单里的一行：一个作品和它的名字，先后照清单里的来。哪个是中文名见 splitNames（一般写在最前面）。 */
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
 * 按作品名找别名用的表。keyOf 说两个名字算不算同一个作品（见 titleKey）：清单里是照 LaunchBox 的原名写的，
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

/**
 * 写进“一行一个作品名”的名单（确认没有别名的名单，见 parseWithoutAliases）时，一个作品名该怎么写：
 * 名字自己以反斜杠、#、[ 或空白开头的，前面加一个反斜杠，不然会被当成注释、分组标题，或者被去掉空白。
 */
export const listedTitle = (title: string): string =>
  /^[\\#[\s]/.test(title) ? `\\${title}` : title;

/**
 * 读“一行一个作品名”的名单：[ 开头的分组标题、# 开头的注释和空行都不算；
 * 作品名前面为了防误认而加的反斜杠（见 listedTitle）去掉。
 * rejectDuplicates 为真时，同一个作品写了两行就报错（确认无别名的名单用）。
 */
export function parseTitleList(
  text: string,
  { rejectDuplicates = false }: { rejectDuplicates?: boolean } = {},
): string[] {
  const titles: string[] = [];
  const lineOf = new Map<string, number>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("[") || trimmed.startsWith("#")) return;
    const title = trimmed.startsWith("\\") ? trimmed.slice(1) : trimmed;
    if (rejectDuplicates) {
      const first = lineOf.get(title.toLowerCase());
      if (first !== undefined) {
        throw new Error(`名单第 ${line} 行和第 ${first} 行是同一个作品：${title}`);
      }
      lineOf.set(title.toLowerCase(), line);
    }
    titles.push(title);
  });
  return titles;
}

/**
 * 读“核对过、确认没有别名”的名单：每行一个作品名，交给 catalog:aliases --apply --without。
 * 同一个作品写了两行报错。
 */
export const parseWithoutAliases = (text: string): string[] =>
  parseTitleList(text, { rejectDuplicates: true });

/**
 * 目录里的一个作品，核对中文名用得上的：名字、热度、现在的中文名和别名（见 WorkNames）、核对的时间（没核对过的是 null）。
 */
export interface AliasWork extends WorkNames {
  title: string;
  popularity: number | null;
  checkedAt: Date | null;
}

/** 核对的情况。 */
export interface AliasProgress {
  /** 有中文名或别名的。 */
  withNames: number;
  /** 中文名、别名都没有、核对过的：确认没有。 */
  confirmedNone: number;
  /** 还没核对过的，热度高的在前。 */
  unchecked: AliasWork[];
}

// 有名字：有中文名，或者有别名。只有英文缩写、没有中文名的（SSX 3 = SSX3）也算
const named = (work: WorkNames): boolean => work.chineseName !== null || work.aliases.length > 0;

/**
 * 目录里的作品，中文名核对到哪一步了。核对过的那一笔记在作品上（works.aliases_checked_at，见 catalog:aliases --apply）：
 * 有中文名或别名的是“确认有”，两样都没有、核对过的是“确认没有”，没核对过的才要核对。
 */
export function aliasProgress(works: readonly AliasWork[]): AliasProgress {
  const unchecked = works.filter((work) => work.checkedAt === null);
  // 热度高的在前；一样高（或者都没有热度）的名字在前的在前，每次排出来都一样
  unchecked.sort(
    (a, b) =>
      (b.popularity ?? -1) - (a.popularity ?? -1) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0),
  );
  return {
    withNames: works.filter(named).length,
    confirmedNone: works.filter((work) => !named(work) && work.checkedAt !== null).length,
    unchecked,
  };
}

/** 要写进库里的：作品在库里的编号，和它新的中文名、别名。names 是 null 时这一回只记核对过，名字不动。 */
export interface AliasUpdate {
  workId: string;
  names: WorkNames | null;
}

/** 一次 --apply 要写什么。 */
export interface AliasApply {
  /** 要写的作品，每个最多一次。既在别名清单里、又在名单里的，以清单为准。 */
  updates: AliasUpdate[];
  /** 清单、名单里写了、目录里却找不到的作品名（多半是 LaunchBox 改了名字，或者写错了）。 */
  missing: string[];
  /** 既有中文名或别名、又在“确认没有”的名单里的：名单里这几行过期了。 */
  both: string[];
}

/**
 * 把一份别名清单（“外文原名 = 中文名, 别名……”）和一份“确认没有”的名单对到目录里的作品上，算出 --apply 要写什么。
 * 清单里的作品换成新的中文名和别名（原来有的换掉），哪个是中文名见 splitNames；名单里的只记核对过、名字不动。
 * keyOf 说两个名字算不算同一个作品（见 titleKey）：清单里是照 LaunchBox 的原名写的，大小写、标点不必和库里的一模一样。
 * 清单里把同一个作品写了两行的报错（见 aliasesBy）。
 */
export function planApply(
  works: readonly (AliasWork & { id: string })[],
  aliasEntries: readonly AliasEntry[],
  without: readonly string[],
  keyOf: (title: string) => string,
): AliasApply {
  aliasesBy(aliasEntries, keyOf);
  const byKey = new Map(works.map((work) => [keyOf(work.title), work]));
  const updates = new Map<string, AliasUpdate>();
  const missing: string[] = [];
  for (const entry of aliasEntries) {
    const work = byKey.get(keyOf(entry.title));
    if (!work) missing.push(entry.title);
    else updates.set(work.id, { workId: work.id, names: splitNames(entry.aliases) });
  }
  const both: string[] = [];
  for (const title of without) {
    const work = byKey.get(keyOf(title));
    if (!work) missing.push(title);
    // 清单里有它的以清单为准：它是有名字的，名单里那一行过期了
    else if (updates.has(work.id)) both.push(title);
    else updates.set(work.id, { workId: work.id, names: null });
  }
  return { updates: [...updates.values()], missing, both };
}
