// 录入时现场打开豆瓣的页面：贴一个书或唱片的条目链接（书也可以按 ISBN 给），把它收进目录，开头这一段是一样的。
// 和导入脚本一个规矩：请求前等 4 到 6 秒、如实写明是哪个程序；被拦就停下，不绕。
// 文件末尾是现场查的开关、节奏和刹车：一次只发一个、被拦之后歇一会儿。
// 只能在服务器端使用。fetch、等待和写库的函数都可以换成假的，方便测试。

import { randomInt } from "node:crypto";
import { blockedMessage, looksBlocked } from "./block.ts";
import type { DoubanBook } from "./book.ts";
import type { DoubanMusic } from "./music.ts";
import { CATALOG_USER_AGENT } from "../user-agent.ts";
import { ensureCover } from "../store/covers.ts";
import { importBook } from "../store/books.ts";
import { importMusic } from "../store/music.ts";
import type { ImportOptions, ImportOutcome } from "../store/types.ts";

// 和 scripts/lib/cli.mts 里 openDb 给回来的连接是同一个类型，这里只用到传进去这一步
type Db = Parameters<typeof importBook>[0];

// 豆瓣图书和音乐的地址。测试时用 DOUBAN_BOOK_ORIGIN、DOUBAN_MUSIC_ORIGIN 换成一台假的服务器，不碰真的豆瓣
export const BOOK_ORIGIN = process.env.DOUBAN_BOOK_ORIGIN ?? "https://book.douban.com";
export const MUSIC_ORIGIN = process.env.DOUBAN_MUSIC_ORIGIN ?? "https://music.douban.com";

export interface PageOptions {
  fetchImpl?: typeof fetch;
  // 请求前等多久。默认和脚本一样 4 到 6 秒，测试里传 0
  pauseMs?: () => Promise<void>;
}

/** 现场写目录时的选项：页面的选项、封面的选项，加上写库的函数（平时用 store/ 里的，测试里换成假的）。 */
export interface LiveOptions extends PageOptions, ImportOptions {
  importBookImpl?: typeof importBook;
  importMusicImpl?: typeof importMusic;
  ensureCoverImpl?: typeof ensureCover;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type FetchedPage =
  | { status: "ok"; html: string; landed: string }
  // 这个地址豆瓣没有收录，或者条目已经不在了
  | { status: "not_found" }
  // 被豆瓣拦了，message 是一句说明
  | { status: "blocked"; message: string };

/**
 * 现场收录一样东西的结果：已经在公共目录里了（outcome.created 是这次才导进来的；coverMissing 表示只是封面没下到）、
 * 豆瓣上没有、被拦了（message 是一句说明）。贴链接收录（subject.ts）和按 ISBN 找（isbn.ts）都是它。
 */
export type LiveImport =
  | { status: "found"; outcome: ImportOutcome; coverMissing: boolean }
  | { status: "not_found" }
  | { status: "blocked"; message: string };

/** 打开一个豆瓣页面，跟着跳转。页面不存在就是没找到；被拦了就带上原因，不去猜它。 */
export async function fetchDoubanPage(
  url: string,
  { fetchImpl = fetch, pauseMs = () => sleep(randomInt(4000, 6000)) }: PageOptions = {},
): Promise<FetchedPage> {
  await pauseMs();
  const response = await fetchImpl(url, {
    headers: {
      "User-Agent": CATALOG_USER_AGENT,
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });

  // 这个页面豆瓣没有收录
  if (response.status === 404) return { status: "not_found" };
  const html = await response.text();
  const landed = response.url || url;
  if (looksBlocked(response.status, landed, html)) {
    return { status: "blocked", message: blockedMessage(response.status, landed) };
  }
  return { status: "ok", html, landed };
}

/** 下载封面要带的选项：怎么发请求、带什么 Referer。 */
const coverOptions = ({ fetchImpl, coverReferer }: LiveOptions): ImportOptions => ({
  fetchImpl,
  coverReferer,
});

/**
 * 写进目录之后再补封面。封面下不到不算没找到：条目已经在目录里了，下次再收录会补。
 * 写进目录的结果 outcome 会被补上封面那几项。
 */
async function addCover(
  db: Db,
  outcome: ImportOutcome,
  editionId: string,
  coverUrl: string | null,
  options: LiveOptions,
): Promise<{ outcome: ImportOutcome; coverMissing: boolean }> {
  if (options.skipCover || outcome.coverMediaId || !coverUrl) {
    return { outcome, coverMissing: outcome.coverMediaId === null };
  }
  try {
    const cover = await (options.ensureCoverImpl ?? ensureCover)(
      db,
      editionId,
      coverUrl,
      coverOptions(options),
    );
    outcome.coverMediaId = cover.coverMediaId;
    outcome.coverAdded = cover.coverAdded;
  } catch {
    // 多半是图片服务器拒绝了这张封面（下得太多它会返回 403）。条目已经进目录了，封面以后再补
  }
  return { outcome, coverMissing: outcome.coverMediaId === null };
}

/**
 * 把一条豆瓣条目（一个版本）写进公共目录，封面挂在版本上。
 */
export async function importBookWithCover(
  db: Db,
  book: DoubanBook,
  options: LiveOptions,
): Promise<{ outcome: ImportOutcome; coverMissing: boolean }> {
  // 先把资料写进去，封面另外下
  const outcome = await (options.importBookImpl ?? importBook)(db, book, {
    ...coverOptions(options),
    skipCover: true,
  });
  return addCover(db, outcome, outcome.editionId, book.coverUrl, options);
}

/**
 * 把一条豆瓣唱片的条目（一个版本）写进公共目录，封面挂在版本上。
 * 条目之前导过、封面也在的，不会再去下载。
 */
export async function importMusicWithCover(
  db: Db,
  music: DoubanMusic,
  options: LiveOptions,
): Promise<{ outcome: ImportOutcome; coverMissing: boolean }> {
  // 先把资料写进去，封面另外下
  const outcome = await (options.importMusicImpl ?? importMusic)(db, music, {
    ...coverOptions(options),
    skipCover: true,
  });
  return addCover(db, outcome, outcome.editionId, music.coverUrl, options);
}

// ---------- 现场查的开关、节奏和刹车 ----------
// 豆瓣没有开放的接口，也不允许抓取。贴链接收录是个人使用下的灰色做法，
// 所以规矩和导入脚本一样：一次一个请求，被拦了就停一段时间，不绕。
// 服务器上一个进程一份，重新启动就清零。

// 被拦之后这么久不再请求
const COOLDOWN_MS = 2 * 60 * 60 * 1000;

let blockedUntil = 0;
let queue: Promise<unknown> = Promise.resolve();

/** 现在不能去豆瓣查的原因：设置里关掉了（off），或者刚被拦过、还在歇（blocked）。能查时是 null。 */
export function doubanPausedReason(): "off" | "blocked" | null {
  if (process.env.DOUBAN_LIVE_LOOKUP === "0") return "off";
  return Date.now() < blockedUntil ? "blocked" : null;
}

/** 豆瓣拒绝了请求：接下来两个小时不再去查。 */
export function noteBlocked(): void {
  blockedUntil = Date.now() + COOLDOWN_MS;
}

/**
 * 一件一件地做：前一件做完了才开始下一件。
 * 同时贴了好几个链接也只会一个一个去查，不会一下子发出去好几个请求。
 */
export function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const turn = queue.then(task);
  // 这一件失败不影响下一件，所以把失败吞掉再接下去
  queue = turn.catch(() => {});
  return turn;
}
