// 自己录的时候判断“是不是同一样东西”，也就是该不该归到同一个作品下。
// 归不归由用户说了算：联想底下“给《X》加一个自己的版本”那一行按它认（见 title-picker.tsx）；
// 自己录的东西找得到同一样已有的，藏品上一直提示，点了“并过去”才并（见 items/queries/merge.ts 和 items/mutations.ts）。
// 导入时只有游戏按标题归成一个作品（见 launchbox/editions.ts 的 groupByTitle）；目录里的书和唱片一个条目一个作品、一个版本，不归并
// （见 catalog/store/subjects.ts）。只比资料、不连数据库，浏览器里也能加载。
// 相对路径带着扩展名：目录的脚本要用 node 直接加载这个文件（见 catalog/launchbox/editions.ts）。

import { builtInTemplate } from "../templates/built-in.ts";
import type { TemplateDef } from "../templates/definition.ts";
import { normalizeKey, romanDigit, samePerson, titleKey } from "./title-keys.ts";
import type { Attributes } from "../templates/validation.ts";
import { layerFields } from "../templates/values.ts";

/**
 * 一样东西：它的标题和基本信息（记在作品层的那些字段）。
 * names 是它别的叫法（作品的中文名和别名）：手填的是中文的游戏名，目录里的作品记的是英文原名，靠它才认得出来。
 */
export interface ThingLike {
  title: string;
  attributes: Record<string, unknown>;
  names?: readonly string[];
}

// 没填的：undefined、null、空串、空数组
const blank = (value: unknown): boolean =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

// 一项上的几个取值，都写成“长相”键，排好序，好比较
const keysOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value])
    .filter((item) => !blank(item))
    .map((item) => normalizeKey(String(item)))
    .filter(Boolean)
    .sort();

// 两边都写了、而且一样。有一边没写的没法比，不当成同一个
const bothEqual = (mine: readonly string[], theirs: readonly string[]): boolean =>
  mine.length > 0 && mine.length === theirs.length && mine.every((key, index) => key === theirs[index]);

// 标题按哪种写法比：模板说了罗马数字和阿拉伯数字算一样的（见 TemplateDef 的 identity）才把这两种写法当成一样
const sameTitle = (numerals: boolean, mine: string, theirs: string): boolean => {
  const key = numerals ? titleKey : normalizeKey;
  const mineKey = key(mine);
  return mineKey !== "" && mineKey === key(theirs);
};

/**
 * 两个标题是不是同一个：只差写法（大小写、标点、空白）的一样，说了罗马数字和阿拉伯数字算一样的模板（游戏）这两种写法也算一样。
 * 空标题不算。
 * templateId 是模板的编号：调用的地方手上只有编号（联想列表里每一行是哪个模板的不一定），所以按编号去预制的定义里
 * 查它怎么比（见 built-in.ts）。自己建的模板没说，不认罗马数字。
 */
export function titleMatches(templateId: string | undefined, mine: string, theirs: string): boolean {
  return sameTitle(builtInTemplate(templateId)?.identity?.numerals === true, mine, theirs);
}

// 每一项都要一样：两边都没写的算一样，只有一边写了的不算
const allWritten = (template: TemplateDef, mine: ThingLike, theirs: ThingLike): boolean =>
  layerFields(template, "work").every((field) => {
    const a = keysOf(mine.attributes[field.key]);
    const b = keysOf(theirs.attributes[field.key]);
    return a.length === 0 ? b.length === 0 : bothEqual(a, b);
  });

/**
 * 两个条目是不是同一样东西，也就是该不该归到同一个作品下。
 * 怎么比写在模板的定义里（见 TemplateDef 的 identity）：书比标题和作者，唱片比标题、表演者和专辑类型，游戏只比标题，
 * 自己建的类别勾了署名的比标题和署名。
 * - 标题得是同一个；
 * - “谁做的”那几项都得是同一个人，写法可以不一样（见 samePerson），有一边没写的不算；
 * - 还要比的那几项，两边都写了就必须一样，有一边没写的不比。
 * 模板没说怎么比的（自己建的类别没勾署名）：基本信息里写了的每一项都得一样，两边都没写的算一样。不知道哪一项能区分，就都要求一样。
 * 标题对得上 theirs 的中文名、别名也算对得上，只差写法的规矩同标题。
 */
export function sameThing(template: TemplateDef, mine: ThingLike, theirs: ThingLike): boolean {
  const identity = template.identity;
  const numerals = identity?.numerals === true;
  if (
    !sameTitle(numerals, mine.title, theirs.title) &&
    !theirs.names?.some((name) => sameTitle(numerals, mine.title, name))
  ) {
    return false;
  }
  if (!identity) return allWritten(template, mine, theirs);

  const text = (attributes: Record<string, unknown>, key: string): string =>
    typeof attributes[key] === "string" ? (attributes[key] as string) : "";
  const makers = identity.makers.every((key) =>
    samePerson(text(mine.attributes, key), text(theirs.attributes, key)),
  );
  const traits = identity.traits.every((key) => {
    const a = keysOf(mine.attributes[key]);
    const b = keysOf(theirs.attributes[key]);
    // 有一边没写的不比
    return a.length === 0 || b.length === 0 || bothEqual(a, b);
  });
  return makers && traits;
}

/** 基本信息以已有的为准：只把原来空着的补上新填的。 */
export function fillBlanks(template: TemplateDef, existing: Attributes, incoming: Attributes): Attributes {
  const next = { ...existing };
  for (const { key } of layerFields(template, "work")) {
    if (blank(existing[key]) && !blank(incoming[key])) next[key] = incoming[key];
  }
  return next;
}

/** 两份版本资料是不是一模一样：键的先后不算，没填的不算。 */
export function sameAttributes(mine: Attributes, theirs: Attributes): boolean {
  const stored = (value: Attributes) =>
    JSON.stringify(
      Object.keys(value)
        .filter((key) => !blank(value[key]))
        .sort()
        .map((key) => [key, value[key]]),
    );
  return stored(mine) === stored(theirs);
}

// 条码类的字段：书的 ISBN、唱片和游戏的条码
const CODE_KEYS = ["isbn", "barcode"] as const;

// 条码比的时候去掉分隔符、不分大小写（手填的可能带着连字符）
export const codeOf = (value: unknown): string =>
  typeof value === "string" ? value.toUpperCase().replace(/[^0-9A-Z]/g, "") : "";

// 一项取值的长相：数组排好序再比，先后不算
const look = (value: unknown): string =>
  JSON.stringify(Array.isArray(value) ? [...value].sort() : value);

/**
 * 自己录的一个版本是不是已有的这一个。两种情况算：
 * - 条码一样（书的 ISBN、唱片和游戏的条码）；
 * - 自己填了的每一项，已有的这个版本上都有、而且一样。只看自己填了的：目录里的资料更全，多出来的不算数。
 *   自己填了形态、目录的没带，就算不一样：那是“目录的版本加上自己选的形态”（见录入表单的 formatChosen）。
 * 对得上几个由调用的人数：恰好一个才换过去，对不上或者分不清就不动（见 items/mutations.ts 的 mergeOwnThing）。
 */
export function sameRelease(mine: Record<string, unknown>, theirs: Record<string, unknown>): boolean {
  if (CODE_KEYS.some((key) => codeOf(mine[key]) && codeOf(mine[key]) === codeOf(theirs[key]))) {
    return true;
  }
  return Object.keys(mine).every(
    (key) => blank(mine[key]) || (!blank(theirs[key]) && look(mine[key]) === look(theirs[key])),
  );
}

/**
 * 标题拆成的一段一段（按标点、空白拆）。在库里找的时候一段一段地模糊找，标点写法不一样的也找得到。
 * 太短的不拿出来找：一两个字符的模糊查找走不了索引，找出来的又太多。
 */
export function titleChunks(title: string): string[] {
  return [...new Set(title.split(/[^\p{L}\p{N}]+/u).filter((chunk) => chunk.length >= 3))];
}

/**
 * 在库里按标题里的一段找时用的几种写法：罗马数字和阿拉伯数字算同一个（见 titleKey），两种都找。
 * 这里只是先粗粗地筛出候选，到底是不是同一个还看 titleMatches。
 */
export function chunkSpellings(chunk: string): string[] {
  const digit = romanDigit(chunk);
  return digit ? [chunk, digit] : [chunk];
}
