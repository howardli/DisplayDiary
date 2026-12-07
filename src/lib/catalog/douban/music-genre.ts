// 豆瓣音乐榜单那一行的最后一段：是流派，还是一个说明（专辑类型、介质、版本）。
// 还有把这一行按分隔符切开的 splitLine。这里只认文字、不读页面，拿保存下来的行就能测。
import { squash } from "../../core/text.ts";

// 豆瓣的流派有数的这一些。最后一段里有这些词的才是流派（“国语电影原声”不算，那是说明）
const GENRE_WORDS =
  /流行|摇滚|民谣|電子|电子|R&B|爵士|古典|轻音乐|說唱|说唱|世界音乐|布鲁斯|雷鬼|拉丁|音乐剧|放克|灵歌|\bFunk\b|\bSoul\b|\bRock\b|\bJazz\b|\bPop\b|\bClassical\b|\bMetal\b|\bPunk\b|\bCountry\b|\bBlues\b|\bReggae\b|\bLatin\b|\bHip.?Hop\b|\bAlternative\b|\bFolk\b|\bElectronic\b/i;

// 专辑类型、介质，以及版本、地区、语言的说明。最后一段是这些的时候，这一行没有写流派
const DESCRIPTOR_KIND: readonly RegExp[] = [
  /专辑|專輯|单曲|單曲|选集|選集|合辑|合輯|精选|精選|合集|现场|現場|演唱[会會]|录音|小样|翻唱|原声|原聲|配乐|soundtrack|\bost\b|\bo\.s\.t\b|\blive\b|\balbums?\b|\bsingles?\b|\bep\b|\bmaxi\b|\bcompilation\b|\bdemo\b|\bmixtape\b|\bstudio\b|remaster|cast recording|\bdebut\b|\bperformer\b|\bbootleg\b/i,
  /\bcd\b|\bcd-?r\b|\bdvd\d*\b|\bbd\b|\d+\s*cd\b|\d+\s*dvd\b|blu-?ray|黑胶|黑膠|蓝胶|磁带|磁帶|卡带|数字|數字|digital|\bvinyl\b|\blp\b|\brecord\b|cassette|\bsacd\b|\bdsd\b|\bvcd\b|\bavcd\b|\busb\b|\bhdd\b|\bmpg\b|\bmp3\b|光碟|唱片|ＣＤ|ＤＶＤ|シングル|xrcd|\bepcd\b|dualdisc/i,
  /\bimport\b|enhanced|explicit|limited|special|deluxe|edition|extra tracks|original recording|reissue|digipak|copy.?protect|^from \w+|版$|通常盤|初回|限定|预售|非卖品|首版|再版|独立发行|獨立發行|配信限定|贴纸|貼紙|海报|海報|poster|sticker|\bstereo\b|\bmono\b|国语|粤语|台语|英语|日语|法语|德语|韩语|不详|注释|\bprom\b|\btaiwan\b|\bchina\b|\bjapan\b|\beurope\b|\bver\./i,
];

/** 这一段是不是一个说明（专辑类型、介质、版本），而不是流派。 */
const isDescriptor = (text: string) => DESCRIPTOR_KIND.some((pattern) => pattern.test(text));

/**
 * 榜单那一行的最后一段是流派，可这一行没写流派时它其实是一个说明（“… / 专辑 / CD”里的 CD）。
 * 说明挪回说明里，流派记成没有。认识的流派、和什么都看不出来的文字，照旧当流派。
 */
export function sortGenre(
  descriptors: readonly string[],
  genre: string | null,
): { descriptors: string[]; genre: string | null } {
  if (genre === null || GENRE_WORDS.test(genre) || genre === "原声" || genre === "原声配乐" || !isDescriptor(genre))
    return { descriptors: [...descriptors], genre };
  return { descriptors: [...descriptors, genre], genre: null };
}

/** 数一数这段文字里括号开着几个：左括号加一、右括号减一。 */
export function openBrackets(text: string): number {
  let depth = 0;
  for (const char of text) {
    if (char === "(" || char === "（") depth++;
    else if (char === ")" || char === "）") depth--;
  }
  return depth;
}

/**
 * 按分隔符把一行切开，每段前后的空白去掉，空段不要。
 * 分隔符是前后带着空格的斜杠：名字自己带的斜杠两边没有空格（AC/DC、放克/灵歌），不算分隔符；
 * 括号里的也不算：几位表演者写在括号里时也是拿斜杠隔开的（“福祿壽（周俊偉 / 金木義則 / 范晓萱） / 2003 / 专辑”）。
 * 榜单的那一行和条目页上的“又名”（“亡命驾驶 / Drive (Original Motion Picture Soundtrack)”）都按它切。
 */
export function splitLine(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === "(" || char === "（") depth++;
    else if (char === ")" || char === "）") depth = Math.max(0, depth - 1);
    const spaced = (text: string | undefined) => text !== undefined && /\s/.test(text);
    if (depth === 0 && char === "/" && (spaced(line[index - 1]) || spaced(line[index + 1]))) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map(squash).filter(Boolean);
}
