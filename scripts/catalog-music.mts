// 把豆瓣音乐的热门唱片导进公共目录，录入时可以直接引用。
// 榜单页（Top 250、流派页）只用来列出候选和取名次，每张唱片的资料都从它的条目页读：条目页上每一项有自己的标签，
// 还多出出版者、条形码、唱片数、ISRC、“其他版本”（专辑编号）、曲目和简介。
// 一个条目是一个版本，归到同一张专辑的作品下（怎么算同一张见 src/lib/catalog/music-albums.ts）。
// 封面挂在版本上；作品自己不存封面，界面上给它显示的图取它最早的那个有封面的版本。
// 版本上按条目页写的记着形态、媒体格式、发行日期、厂牌、条码（见 src/lib/catalog/douban/music-release.ts 的 toMusicEdition），
// 条目的标题和作品的不一样时还有版本名；作品上按名下的版本算出艺术家、专辑类型、首发年份、流派（见 music-albums.ts）。
// 条目页上没写介质的，这些留空。
//
// 用法：
//   npm run catalog:music                                  Top 250
//   npm run catalog:music -- --tag 摇滚,民谣,爵士,古典      再加上这些流派里听过的人最多的唱片
//   npm run catalog:music -- --tag 爵士 --pages 10          每个流派取前几页，一页 20 张
//   npm run catalog:music -- --subjects                    不读榜单，把目录里的唱片（热度高的在前）逐个打开条目页，
//                                                            资料整个换成条目页上的。默认只做还没读过条目页的
//   npm run catalog:music -- --subjects --all              都重读一遍（刷新评分、评价人数和页面上改过的资料）
//   npm run catalog:music -- --file music.json             从准备好的 JSON 导入，不访问豆瓣
// 都可以加 --limit 50（--subjects 时是本次最多处理多少张，别的时候是本次最多新导入多少张）、
// --no-covers（只写资料，不下载封面）和 --keep-going（被豆瓣拦了歇两个小时再接着，最多歇三回；
// 不加就停下来，过几个小时再运行一次，从停下的地方接着做）。
// --pace 2.5-4 把读条目页的间隔从默认的 4 到 6 秒改成 2.5 到 4 秒（单位秒）。间隔越短越容易被豆瓣拦，
// 拦下来至少要等两个小时；没被拦过的节奏别轻易改。
//
// 网络一时不好（请求超时、连接被断）时等一会儿再试这一张，一回比一回等得久；连着几张都取不到，才当成被豆瓣拦了。
//
// 读过的每张唱片都记着一笔（资料里的 page 是 subject），再运行时跳过它，所以做到一半停下来不会白做。
// 封面有了就不动：条目页上的大图和当初从榜单页上下的是同一个文件。只有当初按中图的地址下过的那几百张换成大图。
//
// 流派页按“听过的人数”排序来取，不按评分：按评分排的话，排在前面的都是只有几百人评价的现场和 EP。
// 取回来的还要过一道门槛（评分和评价人数，见 src/lib/catalog/douban/music.ts）。
// Top 250 和流派页上重复的唱片只导一次，名次和流派标签合在一起记。
//
// 访问豆瓣的规矩（放慢速度、被拦就停、如实标明身份）写在 scripts/lib/douban-page.mts 里。
import { readFile } from "node:fs/promises";
import { and, eq, isNull } from "drizzle-orm";
import { externalIds, editions, media, works } from "../src/db/schema.ts";
import {
  isClassic,
  mergeMusic,
  parseMusicListPage,
  parseMusicSubjectPage,
  type DoubanMusic,
} from "../src/lib/catalog/douban/music.ts";
import { BlockedError, NotFoundError } from "../src/lib/catalog/douban/block.ts";
import { openDb, option } from "./lib/cli.mts";
import {
  fetchPage,
  isNetworkError,
  PAGE_PACE,
  pauseBetweenCovers,
  reportBlocked,
} from "./lib/douban-page.mts";
import { importWorks, tallyLine, type Tally } from "./lib/import-works.mts";
import { BLOCKED_WAIT_MS, sleep } from "./lib/launchbox.mts";
import { CoverRefusedError, ensureCover } from "../src/lib/catalog/store/covers.ts";
import { importMusic } from "../src/lib/catalog/store/music.ts";
import type { ImportOptions } from "../src/lib/catalog/store/types.ts";
import { musicFromRaw } from "../src/lib/catalog/douban/music-release.ts";

const USAGE =
  "用法：npm run catalog:music [-- --tag 摇滚,民谣 [--pages 5] | --subjects [--all] | --file <json> | --limit <条数> | --no-covers | --keep-going]";

// Top 250 一页 25 张，一共 10 页；标签页一页 20 张
const TOP_PAGE_SIZE = 25;
const TOP_PAGES = 10;
const TAG_PAGE_SIZE = 20;
// 被拦了之后最多歇几回（一回两个小时），超了就停，下次运行再接着
const MAX_WAITS = 3;
// 图片服务器连着拒绝这么多张封面，就当它开始限制这台机器了
const MAX_REFUSED_IN_A_ROW = 3;
// 网络一时不好时，一张条目页最多再试这几回，每回之前先等这么久
const RETRY_DELAYS_MS = [30_000, 60_000, 120_000];
// 连着这么多张的条目页都取不到，多半是豆瓣在限制这台机器了
const MAX_NETWORK_FAILS_IN_A_ROW = 5;

const subjectsOnly = process.argv.includes("--subjects");
const all = process.argv.includes("--all");
const file = option("--file");
const tags = option("--tag")
  ?.split(/[，,]/)
  .map((tag) => tag.trim())
  .filter(Boolean);
const tagPages = Number(option("--pages") ?? "5");
const limit = Number(option("--limit") ?? "0");
const skipCover = process.argv.includes("--no-covers");
const keepGoing = process.argv.includes("--keep-going");

/** --pace 2.5-4：读条目页的间隔，最短和最长，单位秒。写成别的样子就不运行，免得想写 2.5 却跑成了 25 */
function parsePace(text: string): readonly [number, number] {
  const match = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(text);
  const shortest = match ? Number(match[1]) : Number.NaN;
  const longest = match ? Number(match[2]) : Number.NaN;
  if (!(shortest >= 0.5 && longest > shortest && longest <= 60)) {
    console.error(`--pace 要写成“最短-最长”，单位秒，比如 2.5-4\n${USAGE}`);
    process.exit(1);
  }
  return [Math.round(shortest * 1000), Math.round(longest * 1000)];
}
// 读条目页的间隔。默认 4 到 6 秒（见 douban-page.mts）；调短了容易被拦
const paceOption = option("--pace");
const pace = paceOption === undefined ? PAGE_PACE : parsePace(paceOption);
const paceText = `${pace[0] / 1000} 到 ${pace[1] / 1000} 秒`;

if (
  Number.isNaN(tagPages) ||
  tagPages < 1 ||
  tagPages > 50 ||
  Number.isNaN(limit) ||
  limit < 0 ||
  (all && !subjectsOnly)
) {
  console.error(USAGE);
  process.exit(1);
}

const options: ImportOptions = { skipCover, coverReferer: "https://music.douban.com/" };

/** 目录里一张唱片现在存着的：它的版本、记着资料的那一行、封面的来源地址，和挂着的那个作品的热度。 */
interface Known {
  editionId: string;
  subjectId: string;
  raw: Record<string, unknown>;
  coverSource: string | null;
  // 挂着的那个作品的热度（一张专辑取它几个版本里最大的）
  popularity: number | null;
}

// 封面地址里写着的大小（s、m、l）和文件名。比两张封面是不是同一个文件时只看这两样，不看是哪台图片服务器
const coverSize = (url: string) => /\/view\/subject\/([a-z])\//.exec(url)?.[1] ?? null;
const coverFile = (url: string) => /\/view\/subject\/[a-z]\/[^/]+\/([^/?]+)/.exec(url)?.[1] ?? null;

/** 这张唱片是不是已经读过条目页、不用再读：资料是条目页上来的，封面也是大图。 */
function upToDate(known: Known): boolean {
  return known.raw.page === "subject" && coverSize(known.coverSource ?? "") === "l";
}

/**
 * 这次导入用的封面地址。库里已经有了、和条目页上的大图是同一个文件的，照旧用库里记着的地址，那张封面不动；
 * 别的（库里没有，或者当初是按中图、别的文件的地址下的）用条目页上的，重新下一张换掉。
 */
function coverFor(known: Known | undefined, subjectCover: string | null): string | null {
  const mine = known?.coverSource;
  if (
    mine &&
    subjectCover &&
    coverFile(mine) === coverFile(subjectCover) &&
    coverSize(mine) === coverSize(subjectCover)
  ) {
    return mine;
  }
  return subjectCover;
}

const subjectUrl = (subjectId: string) => `https://music.douban.com/subject/${subjectId}/`;

// 除了编号和唱片名，其余都不知道的一条
const emptyMusic: DoubanMusic = {
  subjectId: "",
  title: "",
  originalTitle: null,
  artist: null,
  releaseDate: null,
  descriptors: [],
  genre: null,
  coverUrl: null,
  rating: null,
  votes: null,
  rank: null,
  tags: [],
};

const { db, close } = openDb();
const started = Date.now();
const tally: Tally = { created: 0, updated: 0, unchanged: 0, noCover: 0, failed: 0 };
// 条目页已经不在了的、读不出唱片信息的
let gone = 0;
let unreadable = 0;
// 被拦之后歇了几回、图片服务器连着拒绝了几张、连着几张条目页没取到
let waits = 0;
let refusedInARow = 0;
let networkFailsInARow = 0;
let known = new Map<string, Known>();

/** 目录里所有的唱片：公共目录里带豆瓣音乐编号的版本。 */
async function loadKnown(): Promise<Map<string, Known>> {
  const rows = await db
    .select({
      editionId: editions.id,
      subjectId: externalIds.externalId,
      raw: externalIds.raw,
      coverSource: media.sourceUrl,
      popularity: works.popularity,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .innerJoin(works, eq(editions.workId, works.id))
    .leftJoin(media, and(eq(media.editionId, editions.id), isNull(media.spaceId)))
    .where(and(eq(externalIds.source, "douban-music"), isNull(works.ownerSpaceId)));
  return new Map(rows.map((row) => [row.subjectId, row]));
}

/**
 * 被拦了：加了 --keep-going 就歇两个小时再接着（最多 MAX_WAITS 回），返回 true；
 * 不加，或者歇够了，返回 false，调用方停下来。
 */
async function rest(message: string): Promise<boolean> {
  if (!keepGoing || waits >= MAX_WAITS) return false;
  waits++;
  console.warn(`${message}，被拦了，歇两个小时再接着（第 ${waits} 回，最多 ${MAX_WAITS} 回）…`);
  await sleep(BLOCKED_WAIT_MS);
  return true;
}

/**
 * 打开一张唱片的条目页，把资料换成上面的。list 是榜单页上读到的那一条（名次、流派标签），新导的才有。
 * 网络一时不好（超时、连接被断）就等一会儿再试这一张；被豆瓣拦了会歇一会儿再试这一张（见 rest）；
 * 歇够了还拦着才抛出去，整个脚本停下来。
 */
async function readSubject(
  label: string,
  candidate: { subjectId: string; list?: DoubanMusic },
): Promise<void> {
  const name = () =>
    candidate.list?.title ?? String(known.get(candidate.subjectId)?.raw.title ?? candidate.subjectId);
  let retries = 0;
  for (;;) {
    try {
      return await readSubjectOnce(label, candidate);
    } catch (error) {
      if (error instanceof BlockedError) {
        if (await rest(label)) continue;
        throw error;
      }
      if (error instanceof CoverRefusedError) {
        // 资料已经写进库里了，只是封面没换成。连着几张都被拒，就是图片服务器开始限制了
        tally.noCover++;
        if (++refusedInARow >= MAX_REFUSED_IN_A_ROW && (await rest(label))) {
          refusedInARow = 0;
          continue;
        }
        console.warn(`${label} 封面没有下到，下一回运行再换：《${name()}》`);
        return;
      }
      if (!isNetworkError(error)) throw error;
      // 网络一时不好：等一会儿再试这一张，一回比一回等得久
      if (retries < RETRY_DELAYS_MS.length) {
        const delay = RETRY_DELAYS_MS[retries++];
        console.warn(`${label} 《${name()}》的条目页没有取到（${error.message}），${Math.round(delay / 1000)} 秒后再试`);
        await sleep(delay);
        continue;
      }
      // 连着几张都取不到，多半是豆瓣在限制这台机器了：当成被拦，歇一会儿再接着；歇不了就停下来
      if (++networkFailsInARow >= MAX_NETWORK_FAILS_IN_A_ROW) {
        networkFailsInARow = 0;
        if (await rest(label)) {
          retries = 0;
          continue;
        }
        throw new BlockedError(
          `连续 ${MAX_NETWORK_FAILS_IN_A_ROW} 张的条目页都取不到（最后一张：${error.message}），看起来是被限制访问了。`,
        );
      }
      // 资料没动，这一张留着下一回运行再读
      tally.failed++;
      console.warn(`${label} 《${name()}》的条目页没有取到，这一张先跳过，下一回运行再读`);
      return;
    }
  }
}

/**
 * 给这张唱片的版本下封面。库里已经有、地址没变的不会再去下；地址变了（当初是按中图下的）就重新下一张换掉。
 * 被图片服务器拒绝时抛出去，交给上面歇着；网络一时不好就先放着，资料已经在库里了，不算这一张出错。
 */
async function fetchCover(
  label: string,
  name: string,
  editionId: string,
  coverUrl: string | null,
): Promise<{ coverMediaId: string | null; coverAdded: boolean; replacedCover: boolean }> {
  const none = { coverMediaId: null, coverAdded: false, replacedCover: false };
  if (skipCover || !coverUrl) return none;
  try {
    const cover = await ensureCover(db, editionId, coverUrl, options, true);
    return { coverMediaId: cover.coverMediaId, coverAdded: cover.coverAdded, replacedCover: Boolean(cover.replacedCover) };
  } catch (error) {
    if (error instanceof CoverRefusedError || !isNetworkError(error)) throw error;
    console.warn(`${label} 封面没有下到（网络一时不好），下一回运行再换：《${name}》`);
    return none;
  }
}

async function readSubjectOnce(
  label: string,
  candidate: { subjectId: string; list?: DoubanMusic },
): Promise<void> {
  const { subjectId } = candidate;
  const mine = known.get(subjectId);
  const name = candidate.list?.title ?? String(mine?.raw.title ?? subjectId);
  if (mine && upToDate(mine)) {
    tally.unchanged++;
    return;
  }

  let html: string;
  try {
    html = await fetchPage(subjectUrl(subjectId), pace);
  } catch (error) {
    // 条目页已经不在了：库里留着原来的资料
    if (!(error instanceof NotFoundError)) throw error;
    gone++;
    console.warn(`${label} 《${name}》的条目页已经不在了，库里留着原来的资料`);
    return;
  }
  networkFailsInARow = 0;
  const subject = parseMusicSubjectPage(html, subjectId);
  if (!subject) {
    unreadable++;
    console.warn(`${label} 《${name}》的条目页读不出唱片的信息，库里留着原来的资料`);
    return;
  }

  // 名次和流派标签只在榜单页上有：导过的从库里的资料带过来，新导的从榜单那一条带过来
  const stored = mine ? (musicFromRaw(subjectId, mine.raw) ?? undefined) : undefined;
  const previous = stored && candidate.list ? mergeMusic(stored, candidate.list) : (stored ?? candidate.list);
  const coverUrl = coverFor(mine, subject.coverUrl);
  // 资料先写进去，封面另外下：下不到不算这一张出错（资料已经在库里了），下一回运行再换
  const outcome = await importMusic(db, mergeMusic(previous, subject), { ...options, skipCover: true });
  const cover = await fetchCover(label, name, outcome.editionId, coverUrl);
  refusedInARow = 0;

  if (outcome.created) {
    tally.created++;
    console.log(`${label} 已导入：《${name}》`);
  } else if (outcome.changed) {
    tally.updated++;
    console.log(`${label} 已按条目页更新：《${name}》`);
  } else {
    tally.unchanged++;
  }
  // 换成了大图是这次才做的，说出来；补上缺的封面不说
  if (cover.replacedCover) console.log(`${label} 封面换成了大图：《${name}》`);
  if (!cover.coverMediaId) tally.noCover++;
  // 这一轮去找过封面（下到了一张，或者去找了没下到）：歇一会儿再要下一张
  const triedCover = !skipCover && Boolean(coverUrl) && (cover.coverAdded || !cover.coverMediaId);
  if (triedCover) await pauseBetweenCovers();
}

/** 读一页榜单页。网络一时不好时等一会儿再试，试完这几回还不好才抛出去。 */
async function fetchListPage(url: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchPage(url);
    } catch (error) {
      if (!isNetworkError(error) || attempt >= RETRY_DELAYS_MS.length) throw error;
      console.warn(`榜单页没有取到（${error.message}），${RETRY_DELAYS_MS[attempt] / 1000} 秒后再试…`);
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}

const seconds = () => Math.round((Date.now() - started) / 1000);
const summary = () =>
  `${tallyLine(tally, "张", skipCover)}，${gone} 张的条目页已经不在了，${unreadable} 张读不出唱片的信息，用时 ${seconds()} 秒。`;

try {
  known = await loadKnown();

  if (file) {
    const rows: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(rows)) throw new Error(`${file} 里应该是一个数组`);
    console.log(`从 ${file} 导入 ${rows.length} 条…`);
    const music = (rows as Partial<DoubanMusic>[]).flatMap((row) => {
      if (!row?.subjectId || !row.title) {
        console.warn("跳过一条：缺少 subjectId 或 title", row);
        return [];
      }
      return [
        {
          ...emptyMusic,
          ...row,
          subjectId: String(row.subjectId),
          descriptors: row.descriptors ?? [],
          tags: row.tags ?? [],
        },
      ];
    });
    const fromFile = await importWorks(db, music, (entry) => entry, importMusic, options, limit);
    console.log(`\n${tallyLine(fromFile, "张", skipCover)}，用时 ${seconds()} 秒。`);
  } else if (subjectsOnly) {
    // 热度高的在前：先做完常被选到的那些
    const candidates = [...known.values()].sort(
      (a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || a.subjectId.localeCompare(b.subjectId),
    );
    const todo = all ? candidates.length : candidates.filter((row) => !upToDate(row)).length;
    console.log(
      `目录里的唱片 ${candidates.length} 张，${all ? "全部重读条目页" : `其中 ${todo} 张还没读过条目页`}。开始逐个读取，每张之间隔 ${paceText}…`,
    );
    let processed = 0;
    const touched = () => tally.created + tally.updated + gone + unreadable + tally.failed;
    for (const [index, row] of candidates.entries()) {
      if (limit && processed >= limit) break;
      const before = touched();
      await readSubject(`[${index + 1}/${candidates.length}]`, { subjectId: row.subjectId });
      if (touched() > before) processed++;
    }
    // 刚写过的在 known 里还是旧的，重新读一遍再数还剩几张
    known = await loadKnown();
    const left = [...known.values()].filter((row) => !upToDate(row)).length;
    console.log(`\n${summary()}`);
    if (left > 0) {
      console.log(
        `还有 ${left} 张没读过条目页，或者封面还没换成大图。再运行一次就接着做：npm run catalog:music -- --subjects`,
      );
    } else {
      console.log("目录里的唱片都读过条目页了。");
    }
  } else {
    // 同一张唱片可能在 Top 250 和好几个流派页上都出现，合成一条
    const found = new Map<string, DoubanMusic>();
    const add = (items: DoubanMusic[]) => {
      for (const item of items) {
        found.set(item.subjectId, mergeMusic(found.get(item.subjectId), item));
      }
      // 一条都读不出来，通常是页面变了，后面的也不用看了
      return items.length > 0;
    };

    for (let page = 0; page < TOP_PAGES; page++) {
      console.log(`读取 Top 250 的第 ${page + 1} 页…`);
      const start = page * TOP_PAGE_SIZE;
      const html = await fetchListPage(`https://music.douban.com/top250?start=${start}`);
      if (!add(parseMusicListPage(html, { start }))) break;
    }
    const inTop = found.size;

    let passed = 0;
    let rejected = 0;
    for (const tag of tags ?? []) {
      for (let page = 0; page < tagPages; page++) {
        console.log(`读取“${tag}”里听过的人最多的第 ${page + 1} 页…`);
        const html = await fetchListPage(
          `https://music.douban.com/tag/${encodeURIComponent(tag)}?type=O&start=${page * TAG_PAGE_SIZE}`,
        );
        const items = parseMusicListPage(html, { tag });
        if (items.length === 0) break;
        // 不够门槛的不导。它在 Top 250 里的话，上面已经收进来了
        const classics = items.filter(isClassic);
        passed += classics.length;
        rejected += items.length - classics.length;
        add(classics);
      }
    }
    if (rejected > 0) {
      console.log(`流派页上有 ${rejected} 张的评分或评价人数不够门槛，没有要。`);
    }
    const fromTags = `Top 250 有 ${inTop} 张，流派页上够得上门槛的有 ${passed} 张，其中有的两边都有`;
    console.log(`一共 ${found.size} 张唱片：${tags?.length ? fromTags : "都来自 Top 250"}。开始逐个打开条目页读取…`);

    for (const [index, list] of [...found.values()].entries()) {
      if (limit && tally.created >= limit) break;
      await readSubject(`[${index + 1}/${found.size}]`, { subjectId: list.subjectId, list });
    }
    console.log(`\n${summary()}`);
  }
} catch (error) {
  // 被拦，或者标签页不存在了
  if (!(error instanceof BlockedError || error instanceof NotFoundError)) throw error;
  reportBlocked(error);
  console.log(`\n停下来之前：${summary()} 再运行一次就从停下的地方接着做。`);
} finally {
  await close();
}
