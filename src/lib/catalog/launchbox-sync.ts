// 换了一份新的 Metadata.zip 之后和目录里已有的比对：哪些是新游戏、哪些的资料变了、哪些只是封面缺着或换了图。
// 只比对、不写库，所以可以拿小段数据来测。写库还是走 store.ts 的 importEdition，这里只挑出要交给它的那几个，
// 没变的一个都不碰（以前是每个都开一个事务去库里比一遍）。
//
// 评分不参与比对：评分和评分人数每天都有人改，真正会变的资料却很少。只变了几分的作品不算“变了”，
// 只把热度（联想排序用的评分数）刷一遍。

import { attrLabel, BUILT_IN } from "../templates/registry.ts";
import type { LaunchBoxEntry } from "./launchbox.ts";
import { sameData, type CatalogEditionInput, type ImportedState, type ImportedWork } from "./store.ts";

/** 报进度时怎么称呼一个版本，比如“The Witcher 3: Wild Hunt · Switch”。 */
export function labelOf(edition: CatalogEditionInput): string {
  return [
    edition.work.title,
    attrLabel(BUILT_IN.game, "edition", edition.attributes, "platform"),
  ]
    .filter(Boolean)
    .join(" · ");
}

// ---------- 全量的范围 ----------

/** 全量的范围：Platforms.xml 里类别是主机、掌机的平台…… */
export const FULL_CATEGORIES: readonly string[] = ["Consoles", "Handhelds"];
/** ……再加上 Windows 和 Mac。别的电脑（C64、ZX Spectrum、MS-DOS……）、街机、手机、弹球不要。 */
export const FULL_PLATFORMS: readonly string[] = ["Windows", "Apple Mac OS"];

/** 全量要的条目：正式发行的（没填类型的也算）、有封面的，平台是主机、掌机或者 Windows、Mac。 */
export function inFullScope(
  game: LaunchBoxEntry,
  categories: ReadonlyMap<string, string>,
): boolean {
  return (
    (game.releaseType ?? "Released") === "Released" &&
    game.covers.some((cover) => cover.fileName || cover.url) &&
    (FULL_PLATFORMS.includes(game.platform) ||
      FULL_CATEGORIES.includes(categories.get(game.platform) ?? ""))
  );
}

// ---------- 有没有新的压缩包 ----------

/**
 * 服务器上那份 Metadata.zip 现在的样子，从响应头里读：ETag、Last-Modified 和大小。
 * LaunchBox 每天换一份整包，换一份这三个至少变一个。
 */
export interface RemoteArchive {
  etag: string | null;
  lastModified: string | null;
  length: number | null;
}

/** 从响应头里读出这三个值。没有的、读不出数的都是 null。 */
export function readRemoteArchive(headers: Headers): RemoteArchive {
  const length = Number(headers.get("content-length"));
  return {
    etag: headers.get("etag"),
    lastModified: headers.get("last-modified"),
    length: Number.isFinite(length) && length > 0 ? length : null,
  };
}

/** 一份压缩包的指纹：三个值接在一起，一样就是同一份。 */
export function archiveFingerprint(archive: RemoteArchive): string {
  return `${archive.etag ?? ""}|${archive.lastModified ?? ""}|${archive.length ?? ""}`;
}

/**
 * 记在 launchbox/sync-state.json 里的：上次同步用的那份压缩包在服务器上是什么样子，
 * 下次运行靠它认出“还是原来那份”，不用再下一遍 100 多 MB。
 */
export interface SyncState {
  remote: RemoteArchive;
  // 这份压缩包是什么时候下下来的、什么时候同步完的。自己放进来、没从服务器下过时 downloadedAt 是 null
  downloadedAt: string | null;
  syncedAt: string | null;
}

/**
 * 服务器上那份要不要重新下来。
 * remote 是它现在的样子，查不到时是 null（那就先用本地那份）；known 是上次记下来的指纹，没记过时是 null；
 * sameLength 说的是本地那份压缩包的大小和服务器上的是不是一样。
 */
export function needDownload(
  remote: RemoteArchive | null,
  known: string | null,
  sameLength: boolean,
): boolean {
  // 查不到有没有新的：用本地那份
  if (!remote) return false;
  if (archiveFingerprint(remote) === known) return false;
  // 第一次运行，没记过指纹：本地那份的大小对得上就当它是同一份，省得白下一遍
  return !(known === null && sameLength);
}

// ---------- 比对 ----------

// 不参与比对的：评分和评分人数，只走热度
const RATING_KEYS: ReadonlySet<string> = new Set(["rating", "ratingCount"]);
// 版本的原始资料里还记着封面的地址。它变了不算资料变了：那是来源换了图，走后面看封面那一步
const EDITION_RAW_IGNORE: ReadonlySet<string> = new Set([...RATING_KEYS, "coverUrl"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** 两份资料里不一样的地方，一层一层报出键的名字。嵌套的对象继续往下找，数组只报它自己的名字；ignore 里的键不看。 */
export function changedKeys(
  mine: Record<string, unknown>,
  theirs: Record<string, unknown>,
  ignore: ReadonlySet<string> = new Set(),
): string[] {
  // 值是 undefined 的键存不进数据库，比的时候也不算（同 store.ts 的 sameData）
  const stored = (value: Record<string, unknown>) =>
    Object.keys(value).filter((key) => value[key] !== undefined && !ignore.has(key));
  const keys = new Set([...stored(mine), ...stored(theirs)]);
  return [...keys].flatMap((key) => {
    if (sameData(mine[key], theirs[key])) return [];
    if (isRecord(mine[key]) && isRecord(theirs[key])) {
      return changedKeys(mine[key], theirs[key]).map((inner) => `${key}.${inner}`);
    }
    return [key];
  });
}

/** 作品的哪里变了。什么都没变时是空数组。热度不在这里，单独走 ratings。 */
function workChanges(
  known: ImportedWork,
  work: CatalogEditionInput["work"],
): string[] {
  const fields: string[] = [];
  if (known.title !== work.title) fields.push("标题");
  if (!sameData(known.aliases, work.aliases)) fields.push("别名");
  fields.push(
    ...changedKeys(known.attributes, work.attributes).map((key) => `attributes.${key}`),
  );
  fields.push(
    ...changedKeys(known.raw, work.raw, RATING_KEYS).map((key) => `raw.${key}`),
  );
  return fields;
}

/** 封面要不要去下：缺着的补上，来源换了图的重新下载。和 importEdition 里的规矩一样。 */
function coverWanted(
  ownerId: string | undefined,
  url: string | null,
  known: ImportedState,
): boolean {
  // 这个封面以前是从哪个地址下来的：没有封面时取不到
  return url !== null && known.coverUrls.get(ownerId ?? "") !== url;
}

export interface Change {
  edition: CatalogEditionInput;
  // 变了的是哪几处，比如“作品：raw.overview”“版本：attributes.releaseDate”
  fields: string[];
}

export interface SyncPlan {
  // 要交给 importEdition 写的，照传进来的先后（热门的在前）
  todo: CatalogEditionInput[];
  // 库里还没有的版本
  created: CatalogEditionInput[];
  // 资料变了的版本
  changed: Change[];
  // 资料没变，只是封面缺着或者换了图
  covers: CatalogEditionInput[];
  // 什么都没变的
  kept: number;
  // 只有热度变了的作品：作品的外部编号 → 新的热度
  ratings: Map<string, number | null>;
}

/**
 * 把整理好的版本和目录里已有的比一遍。
 * editions 是这次要写的全部版本，同一个作品的排在一起；known 是目录里现在存着的（见 store.ts 的 importedState）。
 * 比的规矩和 importEdition 一样：作品只在它的第一个版本上比，写库时也是在那个版本上写的。
 */
export function planSync(
  editions: CatalogEditionInput[],
  known: ImportedState,
  { skipCover }: { skipCover: boolean },
): SyncPlan {
  const plan: SyncPlan = {
    todo: [],
    created: [],
    changed: [],
    covers: [],
    kept: 0,
    ratings: new Map(),
  };
  const worksSeen = new Set<string>();
  for (const edition of editions) {
    const knownWork = known.works.get(edition.workExternalId);
    const fields: string[] = [];
    if (!worksSeen.has(edition.workExternalId)) {
      worksSeen.add(edition.workExternalId);
      if (knownWork) {
        fields.push(...workChanges(knownWork, edition.work).map((field) => `作品：${field}`));
        if (knownWork.popularity !== edition.work.popularity) {
          plan.ratings.set(edition.workExternalId, edition.work.popularity);
        }
      }
    }

    const knownEdition = known.editions.get(edition.externalId);
    // 库里还没有这个版本：连同它属于的作品（也没有的话）一起新建
    if (!knownEdition) {
      plan.created.push(edition);
      plan.todo.push(edition);
      continue;
    }
    fields.push(
      ...changedKeys(knownEdition.attributes, edition.attributes).map(
        (key) => `版本：attributes.${key}`,
      ),
    );
    fields.push(
      ...changedKeys(knownEdition.raw, edition.raw, EDITION_RAW_IGNORE).map(
        (key) => `版本：raw.${key}`,
      ),
    );
    if (fields.length > 0) {
      plan.changed.push({ edition, fields });
      plan.todo.push(edition);
      continue;
    }

    // 资料没变，看封面：带着作品封面的那个版本，作品的封面也要看
    if (
      !skipCover &&
      (coverWanted(knownEdition.id, edition.coverUrl, known) ||
        coverWanted(knownWork?.id, edition.workCoverUrl, known))
    ) {
      plan.covers.push(edition);
      plan.todo.push(edition);
    } else {
      plan.kept++;
    }
  }
  return plan;
}

/** 比对结果的一句话汇总。gone 是以前导过、新数据里没有了的条目数。 */
export function summaryLine(plan: SyncPlan, gone: number): string {
  const ratings = plan.ratings.size;
  return (
    `新导入 ${plan.created.length} 个版本，资料变了 ${plan.changed.length} 个，` +
    `封面要补或要换 ${plan.covers.length} 个，${plan.kept} 个没变` +
    (ratings > 0 ? `；只有热度变了的作品 ${ratings} 个` : "") +
    (gone > 0 ? `；${gone} 个条目在新数据里没有了，保持原样` : "")
  );
}

/** 预演时列出来的清单。每一类最多列 limit 个，多的只报数量。 */
export function detailLines(plan: SyncPlan, limit = 20): string[] {
  const list = <T>(title: string, items: T[], describe: (item: T) => string): string[] => {
    if (items.length === 0) return [];
    const lines = items.slice(0, limit).map((item) => `  ${describe(item)}`);
    if (items.length > limit) lines.push(`  ……还有 ${items.length - limit} 个`);
    return [`${title}（${items.length} 个）：`, ...lines];
  };
  return [
    ...list("新导入", plan.created, labelOf),
    ...list("资料变了", plan.changed, ({ edition, fields }) => `${labelOf(edition)}：${fields.join("、")}`),
    ...list("封面要补或要换", plan.covers, labelOf),
  ];
}
