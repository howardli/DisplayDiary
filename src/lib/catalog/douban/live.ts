// 录入时现场打开豆瓣的页面：贴一个书或唱片的条目链接（书也可以按 ISBN 给），把它收进目录，开头这一段是一样的。
// 和导入脚本一个规矩：请求前等 4 到 6 秒、如实写明是哪个程序；被拦就停下，不绕。
// 现场查的开关、节奏和刹车在 throttle.ts。只能在服务器端或脚本里使用。fetch、等待和写库的函数都可以换成假的，方便测试。

import { randomInt } from "node:crypto";
import type { Database } from "../../../db/types.ts";
import { blockedMessage, looksBlocked } from "./block.ts";
import type { DoubanBook } from "./book.ts";
import type { DoubanMusic } from "./music.ts";
import { FETCH_TIMEOUT_MS, PAGE_PACE, sleep } from "./throttle.ts";
import { CATALOG_USER_AGENT } from "../user-agent.ts";
import { ensureCover } from "../store/covers.ts";
import { importBook } from "../store/books.ts";
import { importMusic } from "../store/music.ts";
import type { ImportOptions, ImportOutcome } from "../store/types.ts";

// 豆瓣图书和音乐的地址。测试时用 DOUBAN_BOOK_ORIGIN、DOUBAN_MUSIC_ORIGIN 换成一台假的服务器，不碰真的豆瓣
export const BOOK_ORIGIN = process.env.DOUBAN_BOOK_ORIGIN ?? "https://book.douban.com";
export const MUSIC_ORIGIN = process.env.DOUBAN_MUSIC_ORIGIN ?? "https://music.douban.com";

interface PageOptions {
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

type FetchedPage =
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

// 豆瓣条目页 HTML 正常不到几百 KB，按 5 MB 上限流式读取，防异常响应撑爆内存
const MAX_HTML_BYTES = 5 * 1024 * 1024;

async function readTextLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return (await response.text()).slice(0, maxBytes);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        chunks.push(value.subarray(0, maxBytes - total));
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** 打开一个豆瓣页面，跟着跳转。页面不存在就是没找到；被拦了就带上原因，不去猜它。 */
export async function fetchDoubanPage(
  url: string,
  { fetchImpl = fetch, pauseMs = () => sleep(randomInt(PAGE_PACE[0], PAGE_PACE[1])) }: PageOptions = {},
): Promise<FetchedPage> {
  await pauseMs();
  const response = await fetchImpl(url, {
    headers: {
      "User-Agent": CATALOG_USER_AGENT,
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  // 这个页面豆瓣没有收录
  if (response.status === 404) return { status: "not_found" };
  const html = await readTextLimited(response, MAX_HTML_BYTES);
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
  db: Database,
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
  db: Database,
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
  db: Database,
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
