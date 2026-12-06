// 换了一份新的 Metadata.zip 之后和目录里已有的比对：哪些是新游戏、哪些的资料变了、哪些只是封面缺着或换了图。
// 只比对、不写库，所以可以拿小段数据来测。写库还是走 store.ts 的 importEdition，这里只挑出要交给它的那几个，
// 没变的一个都不碰（以前是每个都开一个事务去库里比一遍）。
//
// 评分不参与比对：评分和评分人数每天都有人改，真正会变的资料却很少。只变了几分的作品不算“变了”，
// 只把热度（联想排序用的评分数）刷一遍。
//
// 入了库的版本不删：没下到封面的留在目录里，界面上显示无图，记一笔隔几天再试封面（见下面的 Uncovered）。
// 中文名、别名也不在这里比：它们是目录自己的资料，来源的数据里没有。

import { attrLabel, BUILT_IN } from "../templates/registry.ts";
import {
  COMPUTER_PLATFORMS,
  editionExternalId,
  titleKey,
  type LaunchBoxEntry,
} from "./launchbox.ts";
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
/** ……再加上电脑里的 Windows 和 Mac。别的电脑（C64、ZX Spectrum、MS-DOS……）、街机、手机、弹球不要。 */
export const FULL_PLATFORMS: readonly string[] = COMPUTER_PLATFORMS;
/** Platforms.xml 里电脑的类别。这个类别上的条目不写形态（见 launchbox.ts 的 COMPUTER_PLATFORMS） */
export const COMPUTER_CATEGORY = "Computers";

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

// ---------- 没下到封面的条目 ----------

/**
 * 一个条目没下到封面的记录。没下到封面的版本留在目录里（界面上显示无图），可条目还在来源的数据里，
 * 不记一笔的话每天都要把它那张下不到的图重新下一遍。记在 launchbox/uncovered.json 里（见 scripts/lib/launchbox.mts 的 readUncovered）。
 */
export interface Uncovered {
  // 最后一次试是什么时候
  at: string;
  // 连着几回没下到
  failures: number;
  // 试的时候来源上给的封面地址。换了就是来源换了图，不用等到日子
  cover: string | null;
}

// 隔多久再试（小时）。头一回没下到，下次运行照试：多半是网络一时不好、图片服务器一时不肯给；
// 连着两回没下到才隔 3 天，再往后隔 7 天。头一个写成 20 小时而不是 24，是给每天定时跑留的余量：
// 上一次记下的时刻在那一回运行的末尾，这一次比对在开跑不久，按 24 小时算会差一两分钟、白白多等一天
const RETRY_AFTER_HOURS: readonly number[] = [20, 72, 168];

/** 这个条目现在该不该再试：来源换了图马上试，没换就等到了日子再试。 */
export function retryDue(record: Uncovered, cover: string | null, now: number): boolean {
  if (record.cover !== cover) return true;
  const hours = RETRY_AFTER_HOURS[Math.min(record.failures, RETRY_AFTER_HOURS.length) - 1];
  return now - Date.parse(record.at) >= hours * 3_600_000;
}

// 版本的外部编号（“123:edition”）前面那一段就是条目的编号，记录按它找
const entryIdOf = (externalId: string): string => externalId.slice(0, externalId.indexOf(":"));

/**
 * 同步完了记一笔。uncovered 是开跑时读出来的全部记录，waiting 是这次没到再试的日子、封面先没补的条目（见 planSync），照旧记着；
 * coverless 是这次去找过封面、还是没下到的版本：连着没下到的回数加一、日子换成现在，记下它试的那张图的地址。
 * 剩下的记录不用再留：到了日子试了一回、下到了的，数据里已经没有了的。
 */
export function rememberUncovered(
  uncovered: ReadonlyMap<string, Uncovered>,
  waiting: ReadonlySet<string>,
  coverless: readonly CatalogEditionInput[],
  now = Date.now(),
): Map<string, Uncovered> {
  const next = new Map([...uncovered].filter(([id]) => waiting.has(id)));
  for (const edition of coverless) {
    const id = entryIdOf(edition.externalId);
    next.set(id, {
      at: new Date(now).toISOString(),
      failures: (uncovered.get(id)?.failures ?? 0) + 1,
      cover: edition.coverUrl,
    });
  }
  return next;
}

// ---------- 每个作品用目录里的哪一个 ----------

/**
 * 每个作品（同名的条目归成的那一组）在目录里对应哪一个：交回 标题（titleKey）→ 作品的外部编号。
 * groups 是这次要导的各组条目，known 是目录里现在存着的，preferred 是每个标题在整份数据库里编号最小的条目
 * （见 launchbox.ts 的 workIds），作品本来就拿它当编号。
 *
 * 目录里已经有这个编号的作品就用它，哪怕它现在一个版本都没有。来源会把条目改名字：Windows 上的重制版
 * 从原来的名字里拆出去单成一个游戏，同步给新名字建了作品，版本却还留在旧名字的作品下（以前不挪），
 * 于是新作品一直空着。现在这一组的版本都归到它这里，由比对和 importEdition 挪过去。
 *
 * 没有这个编号的作品，多半是整个标题改了名：看哪个作品实际握着这一组的版本，握得最多的那个沿用
 * （之后它会被改成新的名字）。别的组按编号认领的作品不能抢：那边的组还在，抢过来两组就并成一个了。
 * 一个都没有就还用这个编号，由 importEdition 新建。
 */
export function resolveWorks(
  groups: readonly (readonly LaunchBoxEntry[])[],
  known: ImportedState,
  preferred: ReadonlyMap<string, string>,
): Map<string, string> {
  const wanted = groups.map((group) => {
    const key = titleKey(group[0].name);
    return { key, group, id: preferred.get(key) ?? group[0].databaseId };
  });
  const claimed = new Set(wanted.filter((item) => known.works.has(item.id)).map((item) => item.id));
  const resolved = new Map<string, string>();
  for (const { key, group, id } of wanted) {
    if (known.works.has(id)) {
      resolved.set(key, id);
      continue;
    }
    const holding = new Map<string, number>();
    for (const entry of group) {
      const holder = known.editions.get(editionExternalId(entry))?.workExternalId;
      if (holder && !claimed.has(holder)) holding.set(holder, (holding.get(holder) ?? 0) + 1);
    }
    // 握得最多的沿用；一样多时编号小的在前，每次排出来都一样
    const [best] = [...holding].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
    );
    resolved.set(key, best?.[0] ?? id);
  }
  return resolved;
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

/** 作品的哪里变了。什么都没变时是空数组。热度不在这里，单独走 ratings；中文名、别名不归来源管，不比。 */
function workChanges(
  known: ImportedWork,
  work: CatalogEditionInput["work"],
): string[] {
  const fields: string[] = [];
  if (known.title !== work.title) fields.push("标题");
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
  // 上回就没下到封面、还没到再试的日子，这次封面先没补的条目（记的是条目的编号）。它们的记录要接着记着
  waiting: Set<string>;
  // 只有热度变了的作品：作品的外部编号 → 新的热度
  ratings: Map<string, number | null>;
}

/**
 * 把整理好的版本和目录里已有的比一遍。
 * editions 是这次要写的全部版本，同一个作品的排在一起；known 是目录里现在存着的（见 store.ts 的 importedState）。
 * 比的规矩和 importEdition 一样：作品只在它的第一个版本上比，写库时也是在那个版本上写的。
 * 只写资料（skipCover）时不看封面。uncovered 是没下到封面的记录（见 Uncovered）：已经在目录里、还没有封面的版本，
 * 记录没到再试的日子、来源也没换图的，这次不去补封面，记进 waiting。资料变了的照常更新，还没导过的条目有记录也照样新建。
 */
export function planSync(
  editions: CatalogEditionInput[],
  known: ImportedState,
  {
    skipCover,
    uncovered = new Map(),
    now = Date.now(),
  }: {
    skipCover: boolean;
    uncovered?: ReadonlyMap<string, Uncovered>;
    now?: number;
  },
): SyncPlan {
  const plan: SyncPlan = {
    todo: [],
    created: [],
    changed: [],
    covers: [],
    kept: 0,
    waiting: new Set(),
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
    // 来源把这个条目归到了另一个作品下（多半是改了名字）：挪过去
    if (knownEdition.workExternalId !== edition.workExternalId) fields.push("版本：作品");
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

    // 上回就没下到、还没到再试的日子、来源也没换图的：这次先不补，省得天天去要那张下不到的图
    const entryId = entryIdOf(edition.externalId);
    const record = uncovered.get(entryId);
    if (
      !skipCover &&
      record &&
      !known.coverUrls.has(knownEdition.id) &&
      !retryDue(record, edition.coverUrl, now)
    ) {
      plan.waiting.add(entryId);
      plan.kept++;
      continue;
    }

    // 资料没变，看封面
    if (!skipCover && coverWanted(knownEdition.id, edition.coverUrl, known)) {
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
  const waiting = plan.waiting.size;
  return (
    `新导入 ${plan.created.length} 个版本，资料变了 ${plan.changed.length} 个，` +
    `封面要补或要换 ${plan.covers.length} 个，${plan.kept} 个没变` +
    (waiting > 0 ? `（其中 ${waiting} 个上回没下到封面、还没到再试的时候，这次先不补）` : "") +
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
