// 把一串条目逐个写进公共目录，每导一个报一声，最后报总数。导入脚本共用。

import { BlockedError } from "../../src/lib/catalog/douban/block.ts";
import { pauseBetweenCovers } from "./douban-page.mts";
import { CoverRefusedError } from "../../src/lib/catalog/store/covers.ts";
import { importEdition } from "../../src/lib/catalog/store/editions.ts";
import type { ImportOutcome, ImportOptions } from "../../src/lib/catalog/store/types.ts";

// 图片服务器连着拒绝这么多张封面，就当它开始限制这台机器了，停下来
export const MAX_REFUSED_IN_A_ROW = 3;
// 被图片服务器拦了、又接着下时，歇这么久
export const BLOCKED_WAIT_MS = 2 * 60 * 60 * 1000;

/** 连着被拒了这么多张封面时抛的错：停下来，别一张接一张地再去要。last 是最后被拒的那张封面的地址。 */
export const coverServerLimited = (last: string): BlockedError =>
  new BlockedError(
    `图片服务器连着拒绝了 ${MAX_REFUSED_IN_A_ROW} 张封面（最后一张：${last}），看起来是被限制访问了。`,
  );

// 和 scripts/lib/cli.mts 里 openDb 给回来的连接是同一个类型，这里只用到传进去这一步
export type Db = Parameters<typeof importEdition>[0];

export interface Tally {
  created: number;
  updated: number;
  // 之前导过、这次什么都没变的
  unchanged: number;
  noCover: number;
  failed: number;
}

/** 各个来源不一样的几处。不给就是豆瓣的规矩。 */
interface ImportBehavior<I> {
  // 两张封面之间歇一会儿
  pauseBetweenCovers?: () => Promise<void>;
  // 没找到封面时，接在“已导入”后面说的话
  missingCoverNote?: string;
  // 报进度时怎么称呼这一条。不给就是作品的标题
  labelOf?: (input: I) => string;
  // 某一条去找过封面、还是没下到时叫一声。没下到的留在目录里，想记下来隔几天再试的用（见 launchbox.mts 的 applySync）
  onCoverless?: (input: I) => void;
}

/**
 * 逐个导入。limit 大于 0 时，新导入的条数到了就停，后面的留到下次再运行。
 * 导过的条目只更新资料，封面有了就不动。
 * importOne 负责把一条写进目录，比如 importMusic、importEdition。
 */
export async function importWorks<I extends { coverUrl: string | null }>(
  db: Db,
  entries: I[],
  importOne: (db: Db, input: I, options: ImportOptions) => Promise<ImportOutcome>,
  options: ImportOptions,
  limit = 0,
  behavior: ImportBehavior<I> = {},
): Promise<Tally> {
  const pause = behavior.pauseBetweenCovers ?? pauseBetweenCovers;
  const missingCoverNote = behavior.missingCoverNote ?? "（豆瓣上没有封面）";
  const labelOf =
    behavior.labelOf ?? ((input: I) => String((input as { title?: unknown }).title ?? ""));
  const tally: Tally = { created: 0, updated: 0, unchanged: 0, noCover: 0, failed: 0 };
  let refusedInARow = 0;
  for (const [index, input] of entries.entries()) {
    const label = `[${index + 1}/${entries.length}]`;
    const name = labelOf(input);
    try {
      const outcome = await importOne(db, input, options);
      refusedInARow = 0;
      if (outcome.created) {
        tally.created++;
        // 只在真的去找过封面时才说“没有封面”。来源上有图却没弄成的（没下到、图认不出），和来源上就没有图的，是两回事
        const cover =
          outcome.coverMediaId || options.skipCover
            ? ""
            : outcome.coverFailed
              ? `（封面没有弄成：${outcome.coverFailed}，界面上先显示无图）`
              : input.coverUrl
                ? "（封面没有下到，界面上先显示无图）"
                : missingCoverNote;
        console.log(`${label} 已导入${cover}：《${name}》`);
      } else if (outcome.changed ?? true) {
        tally.updated++;
        // 来源把这一条归到了另一个作品下：说出来是挪了，不是资料变了
        if (outcome.moved) console.log(`${label} 挪到了另一个作品下：《${name}》`);
        // 换了封面和补上封面是两回事，分开说
        if (outcome.coverAdded) {
          console.log(
            `${label} ${outcome.replacedCover ? "换上了新的封面" : "补上了封面"}：《${name}》`,
          );
        }
      } else {
        // 之前导过，这次什么都没变：不动
        tally.unchanged++;
      }
      if (!outcome.coverMediaId) tally.noCover++;
      // 这一轮去找过封面（下到了一张，或者去找了没下到）：歇一会儿再要下一张
      const triedCover =
        !options.skipCover && Boolean(input.coverUrl) && (outcome.coverAdded || !outcome.coverMediaId);
      if (triedCover && !outcome.coverMediaId) {
        behavior.onCoverless?.(input);
        // 新导入的那一条在“已导入”后面已经说了；这里说的是导过的那一回又没补上
        if (!outcome.created) {
          console.warn(
            outcome.coverFailed
              ? `${label} 封面还是没弄成（${outcome.coverFailed}），界面上先显示无图：《${name}》`
              : `${label} 封面还是没下到，界面上先显示无图：《${name}》`,
          );
        }
      }
      if (triedCover) await pause();
      if (outcome.created && limit && tally.created >= limit) break;
    } catch (error) {
      // 资料已经写进库里了，只是封面没有下到：版本留在目录里，界面上显示无图。连着几张都被图片服务器拒绝，
      // 就是它开始限制这台机器了：停下来，别一张接一张地再去要
      if (error instanceof CoverRefusedError) {
        tally.noCover++;
        if (++refusedInARow >= MAX_REFUSED_IN_A_ROW) throw coverServerLimited(error.message);
        behavior.onCoverless?.(input);
        console.warn(`${label} 封面没有下到，先留在目录里、界面上显示无图：《${name}》`);
        continue;
      }
      // 剩下的出错是资料没写进去：封面没弄成的不算出错（见上）。多半是下载到一半断了，再运行一次会接着做
      tally.failed++;
      console.warn(
        `${label} 《${name}》出了问题：`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return tally;
}

/**
 * 用人话报一下这次导得怎么样。skipCover 时不去找封面，就不报没有封面的数量；
 * “没有变化”只有做“没变就不动”的导入（游戏）才会数，是 0 就不提。
 */
export function tallyLine(tally: Tally, unit: string, skipCover = false): string {
  const { created, updated, unchanged, noCover, failed } = tally;
  const covers = skipCover ? "" : `，其中 ${noCover} ${unit}没有封面`;
  const same = unchanged > 0 ? `，${unchanged} ${unit}没有变化` : "";
  return `\n新导入 ${created} ${unit}，更新 ${updated} ${unit}${same}${covers}，${failed} ${unit}出错`;
}
