// 搜索词的规范化、分词与纯文字匹配。录入联想、藏品搜索和“按基本信息找到”的判断共用同一套规则，
// 不连数据库也不依赖 React，服务器和单元测试都可以直接加载。
// 字符折叠表与迁移 0030_work_search_index.sql 里的 work_search_text / work_search_compact 保持一致。

/** 拉丁字母变音/重音字符 → 对应的基本小写拉丁字母（不碰日文假名浊点）。 */
export const ACCENT_FROM = "àáâãäåāăąǎçćčđèéêëēĕìíîïīǐłñńòóôõöøōřśšùúûüūůǔýÿźżž";
export const ACCENT_TO = "aaaaaaaaaacccdeeeeeeiiiiiilnnooooooorssuuuuuuuyyzzz";

/** 折叠文本时要额外去掉的字符：英文撇号（Baldur's → baldurs，Assassin's → assassins）。 */
export const FOLD_FROM = `${ACCENT_FROM}'’`;

/** 紧凑文本时额外去掉的空白与常见标题标点（Spider-Man → spiderman，S.T.A.L.K.E.R. → stalker）。 */
export const COMPACT_FROM = `${FOLD_FROM} \t\n\r:-_：·•・—–～~!！?？,，。、()（）[]【】《》「」『』/／&＆+"“”.`;

const ACCENT_MAP = new Map<string, string>(
  [...ACCENT_FROM].map((ch, idx) => [ch, ACCENT_TO[idx]]),
);
const FOLD_DROP = new Set(["'", "’"]);
const COMPACT_DROP = new Set([...COMPACT_FROM.slice(ACCENT_FROM.length)]);

// 阿拉伯数字 ↔ 罗马数字（只用于完整词，避免把单字母 v/x 误当成单词里的字母匹配）
const ARABIC_TO_ROMAN: Readonly<Record<string, string>> = {
  "2": "ii",
  "3": "iii",
  "4": "iv",
  "5": "v",
  "6": "vi",
  "7": "vii",
  "8": "viii",
  "9": "ix",
  "10": "x",
  "11": "xi",
  "12": "xii",
  "13": "xiii",
  "14": "xiv",
  "15": "xv",
  "16": "xvi",
};

const ROMAN_TO_ARABIC: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(ARABIC_TO_ROMAN).map(([arabic, roman]) => [roman, arabic]),
);

// 搜索词最多拆成几个词，避免极端超长输入构造过多 SQL 条件
const MAX_TOKENS = 6;
// 紧凑无空白子串匹配的最短长度：过短（如 "ow"、"er"）容易跨词边界误命中（"t[o w]orld"）
const MIN_COMPACT_SUBSTRING = 4;

/** 折叠一段文字：转小写、折掉拉丁重音、去掉英文撇号，保留空格与其它标点。 */
export function foldSearchText(text: string): string {
  let out = "";
  for (const ch of text.toLowerCase()) {
    if (FOLD_DROP.has(ch)) continue;
    out += ACCENT_MAP.get(ch) ?? ch;
  }
  return out;
}

/** 紧凑化一段文字：在折叠的基础上再去掉空白与常见标题标点。 */
export function compactSearchText(text: string): string {
  let out = "";
  for (const ch of text.toLowerCase()) {
    if (COMPACT_DROP.has(ch)) continue;
    out += ACCENT_MAP.get(ch) ?? ch;
  }
  return out;
}

/** 搜索词拆出的单个词。roman / arabic 是它对应的罗马或阿拉伯数字写法（有的话按整词或子串互通）。 */
export interface SearchToken {
  text: string;
  /** 数字词对应的罗马数字（如 "7" → "vii"），匹配时按拉丁词边界，避免 "5"→"v" 误中 "devil"。 */
  roman?: string;
  /** 罗马数字词对应的阿拉伯数字（如 "vii" → "7"）。 */
  arabic?: string;
}

/** 解析后的搜索词，供 SQL 查询（queries/search-sql.ts）与纯文本校验（lookup-match.ts）共用。 */
export interface ParsedSearchQuery {
  /** 原始去首尾空白后的词。 */
  raw: string;
  /** 拆出的各个词（空白和常见标点作为分隔；数字之间的连字符保留，如 ISBN 或 10-2）。 */
  tokens: SearchToken[];
  /**
   * 用于紧凑子串匹配（去空白和标点后的整串），如 "spiderman" 匹配 "Spider-Man"、"gta 6" 匹配 "GTA6"。
   * 过短或包含数字间连字符（如带连字符的 ISBN）时为 null，避免误命中。
   */
  compactQuery: string | null;
  /**
   * 精确/前缀匹配排位用的紧凑写法（含阿拉伯↔罗马数字变体），
   * 如 "final fantasy 7" → ["finalfantasy7", "finalfantasyvii"]；"gta 6" → ["gta6", "gtavi"]。
   */
  exactKeys: string[];
}

// 常见标题分隔符（不含 '-'，连字符单独按是否夹在数字之间处理）
const SEPARATOR_RE = /[\s:：·•・—–～~!！?？,，。、()（）[\]【】《》「」『』/／&＆+"“”_]+/g;

// 把不在数字之间的连字符拆成空格：Spider-Man → Spider Man，而 978-12-3456-789-0、10-2 保持原样
const splitNonDigitHyphens = (text: string): string =>
  text.replace(/(?<!\d)-|-(?!\d)/g, " ");

/**
 * 解析一段搜索输入：规范化、拆分多词、识别罗马/阿拉伯数字互通、生成紧凑键与排位键。
 * 全是标点或空白时，回退保留折叠后的原文，让按符号搜索也能照常工作。
 */
export function parseSearchQuery(raw: string): ParsedSearchQuery {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { raw: "", tokens: [], compactQuery: null, exactKeys: [] };
  }

  const folded = foldSearchText(trimmed);
  const hasDigitHyphen = /\d-\d/.test(folded);
  const parts = splitNonDigitHyphens(folded)
    .replace(SEPARATOR_RE, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

  // 全是标点时（如 "!!!"）回退用原文单 token
  const rawTokens = (parts.length > 0 ? parts : [folded]).slice(0, MAX_TOKENS);
  const tokens: SearchToken[] = rawTokens.map((text) => {
    const roman = ARABIC_TO_ROMAN[text];
    if (roman) return { text, roman };
    // 单字母的罗马数字（v、x）只在多词查询里互通阿拉伯数字，避免单输 "x" 时把所有带 "10" 的都捞出来
    const arabic =
      text.length >= 2 || rawTokens.length > 1 ? ROMAN_TO_ARABIC[text] : undefined;
    return arabic ? { text, arabic } : { text };
  });

  const compact = compactSearchText(trimmed);
  const compactQuery =
    !hasDigitHyphen && compact.length >= MIN_COMPACT_SUBSTRING ? compact : null;

  // 排位用的精确/前缀键：原紧凑串 + 把末尾或独立的数字/罗马数字互换后的变体
  const exactKeys: string[] = [];
  if (!hasDigitHyphen && compact.length > 0) {
    exactKeys.push(compact);
    const swapped = tokens.map((tok) => tok.roman ?? tok.arabic ?? tok.text).join("");
    const swappedCompact = compactSearchText(swapped);
    if (swappedCompact && swappedCompact !== compact) {
      exactKeys.push(swappedCompact);
    }
  }

  return { raw: trimmed, tokens, compactQuery, exactKeys };
}

// 判断罗马数字词是否以独立词出现在已折叠文本里（两侧不能紧挨拉丁字母或数字）
function hasWholeLatinWord(foldedText: string, word: string): boolean {
  let from = 0;
  while (true) {
    const idx = foldedText.indexOf(word, from);
    if (idx === -1) return false;
    const before = idx > 0 ? foldedText[idx - 1] : "";
    const after = idx + word.length < foldedText.length ? foldedText[idx + word.length] : "";
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
    from = idx + 1;
  }
}

/**
 * 纯内存判断一段文本是否命中解析后的搜索词（与 queries/search-sql.ts 的 SQL 条件语义完全一致）。
 */
export function matchesSearchText(text: string, query: ParsedSearchQuery): boolean {
  if (query.tokens.length === 0) return false;
  const folded = foldSearchText(text);
  const tokensMatched = query.tokens.every(
    (tok) =>
      folded.includes(tok.text) ||
      (tok.roman !== undefined && hasWholeLatinWord(folded, tok.roman)) ||
      (tok.arabic !== undefined && folded.includes(tok.arabic)),
  );
  if (tokensMatched) return true;
  if (query.compactQuery !== null) {
    return compactSearchText(text).includes(query.compactQuery);
  }
  return false;
}
