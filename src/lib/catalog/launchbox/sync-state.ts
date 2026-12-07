// 同步时记在 launchbox/ 下的两样状态：上次用的那份 Metadata.zip 在服务器上是什么样（要不要重新下，见 sync-state.json），
// 和哪些条目没下到封面（隔几天再试，见 uncovered.json）。比对和写库不在这儿，见 launchbox/sync.ts。
import type { CatalogEditionInput } from "../store/editions.ts";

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
export const entryIdOf = (externalId: string): string => externalId.slice(0, externalId.indexOf(":"));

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
