// 比较名字用的几个“长相”键，判断两个条目是不是同一样东西时用。
// 导入（见 store/books.ts 的 importBook、music-albums.ts 的归专辑、launchbox/metadata.ts 的按标题归作品）和录入时系统的自动归类
// （见 src/lib/works/same-thing.ts）用的是同一套。
// 单独放一个文件、不引别的：录入表单在浏览器里也要用它，不能把解析页面的那一套（cheerio）带进去。

/** 比较书名、唱片名时用：忽略大小写、空白和标点。 */
export function normalizeKey(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

// 去掉括号里的国别标记（“[英]”“（美）”，写法不统一）和“（口述）”这类括着的说明。只去很短的，括着的英文名、原名要留着
const unmarked = (text: string | null | undefined): string =>
  (text ?? "").replace(/[[【(（][^\]】)）]{1,6}[\]】)）]/g, "");

// 署名里的英文名：只留拉丁字母，去掉重音符号，小写。words 是一个个词，用来看它是不是只有缩写
const latinOf = (text: string) => {
  const words = (text.normalize("NFD").replace(/\p{M}+/gu, "").match(/\p{Script=Latin}+/gu) ?? []).map(
    (word) => word.toLowerCase(),
  );
  return { key: words.join(""), initialsOnly: words.every((word) => word.length === 1) };
};

// 署名里的中文名：只留汉字
const hanOf = (text: string): string => text.match(/\p{Script=Han}/gu)?.join("") ?? "";

/**
 * 两个署名是不是同一个人。书的作者、唱片的表演者都按它比，比的始终是整个署名（几个人合著的当一个整体比，
 * 先后换了的算两个）。没署名的永远不算。下面任意一条成立就是同一个人：
 * - 写法一样：只差国别标记、大小写、重音符号、标点、空白；
 * - 一边只有英文名，另一边英文名和中文名都写了，英文名一样：Atul Gawande 和 [美] 阿图·葛文德（Atul Gawande）；
 * - 一边只有中文名，另一边两个都有，中文名一样：阿加莎·克里斯蒂 和 阿加莎·克里斯蒂 (Agatha Christie)；
 * - 一边的名字是另一边的开头，后面多带了译名、乐团名或者合作者：Taylor Swift 和 Taylor Swift 泰勒·斯威夫特，
 *   班得瑞 和 班得瑞乐团。
 * 英文名只剩缩写的（“J.K. 罗琳”里的 J.K.）不拿来单独比：不同的人缩写一样的太多，所以 J.K. Rowling 和
 * [英] J. K. 罗琳现在是两个人。一个只有中文、一个只有英文名的（“阿加莎·克里斯蒂”和“Agatha Christie”）也认不出来。
 */
export function samePerson(mine: string | null | undefined, theirs: string | null | undefined): boolean {
  const a = unmarked(mine);
  const b = unmarked(theirs);
  const keyA = normalizeKey(a);
  const keyB = normalizeKey(b);
  // 没署名的没法比
  if (keyA === "" || keyB === "") return false;
  if (keyA === keyB) return true;

  const latinA = latinOf(a);
  const latinB = latinOf(b);
  if (
    latinA.key !== "" &&
    latinA.key === latinB.key &&
    !latinA.initialsOnly &&
    (hanOf(a) === "" || hanOf(b) === "")
  ) {
    return true;
  }
  const hanA = hanOf(a);
  const hanB = hanOf(b);
  if (hanA !== "" && hanA === hanB && (latinA.key === "" || latinB.key === "")) return true;

  // 太短的不当开头：一个字的署名碰上的太多
  return Math.min(keyA.length, keyB.length) >= 2 && (keyA.startsWith(keyB) || keyB.startsWith(keyA));
}

// 两个字母以上的罗马数字当阿拉伯数字：Final Fantasy VII 和 Final Fantasy 7 是同一个。
// 单个字母的不算，Mega Man X 和 Mega Man 10 是两个游戏。
const ROMAN: Record<string, string> = { II: "2", III: "3", IV: "4", VI: "6", VII: "7", VIII: "8", IX: "9" };

/** 这个词写成罗马数字时对应的阿拉伯数字（II 到 IX），别的词没有。 */
export function romanDigit(word: string): string | undefined {
  return ROMAN[word.toUpperCase()];
}

/**
 * 游戏标题的“长相”，只用来判断两个条目是不是同一个作品：
 * 大小写、标点、空格、拉丁字母上的重音符号都不算，罗马数字和阿拉伯数字算同一个。
 */
export function titleKey(name: string): string {
  // 只去掉拉丁字母上的重音符号，日文假名上的浊点不动
  const plain = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0000-\u02af\u1e00-\u1eff]\p{M}+/gu, (letter) => letter[0]);
  return plain
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .map((word) => ROMAN[word.toUpperCase()] ?? word)
    .join(" ");
}
