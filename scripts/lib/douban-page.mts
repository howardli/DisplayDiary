// 访问豆瓣的页面，导入脚本共用。一次只发一个请求，之间隔 4 到 6 秒；一旦发现被拦就抛出 BlockedError。
//
// 豆瓣没有开放的接口，也不允许抓取，还可能封 IP，所以这里：
//   - 页面请求一次只发一个，之间隔 4 到 6 秒；
//   - 发现被拦（状态码不对、被带到登录或验证页、页面上出现“异常请求”）就停下。
//     已导入的都在库里，过几个小时再运行会从停下的地方继续；
//   - 请求里如实写明是哪个程序，不冒充浏览器。豆瓣因此拒绝的话就停下，不绕。
//
// 怎么算被拦写在 src/lib/catalog/douban-block.ts，录入时按 ISBN 现场查书也用它。

import { randomInt } from "node:crypto";
import {
  BLOCKED_TEXT,
  BLOCKED_URL,
  BlockedError,
  NotFoundError,
  blockedMessage,
} from "../../src/lib/catalog/douban-block.ts";
import { CATALOG_USER_AGENT } from "../../src/lib/catalog/user-agent.ts";

// 脚本里的 catch 还在用这两个名字
export { BlockedError, NotFoundError };

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 两张封面之间歇一会儿。
 * 图片服务器不看页面的节奏：有一回一小时内连着下了一千七百多张，它就开始返回 403 了。
 */
export function pauseBetweenCovers(): Promise<void> {
  return sleep(randomInt(2000, 4000));
}

// 两次页面请求之间隔多久：4 到 6 秒。书和以前几次导入都是按这个节奏跑完的
export const PAGE_PACE: readonly [number, number] = [4000, 6000];

/**
 * 取一个豆瓣页面。两次请求之间隔 4 到 6 秒（pace 可以改，单位毫秒，是隔多久的最小值和最大值），
 * 页面不存在时抛出 NotFoundError，被拦时抛出 BlockedError。
 * pace 调得越短越容易被拦，拦下来至少要等两个小时：只有明确愿意担这个风险时才改。
 */
export async function fetchPage(
  url: string,
  pace: readonly [number, number] = PAGE_PACE,
): Promise<string> {
  await sleep(randomInt(pace[0], pace[1] + 1));
  const response = await fetch(url, {
    headers: {
      "User-Agent": CATALOG_USER_AGENT,
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) {
    throw new NotFoundError(`${url} 已经不存在了（404）`);
  }
  const html = await response.text();
  const landed = response.url || url;
  if (!response.ok || BLOCKED_URL.test(landed) || BLOCKED_TEXT.test(html.slice(0, 20000))) {
    throw new BlockedError(blockedMessage(response.status, landed));
  }
  return html;
}

/**
 * 是不是网络一时不好：请求超时、连接被断、域名解析不到。这不是被拦（被拦是 BlockedError），过一会儿再试多半就好了，
 * 所以调用方可以等一会儿再试，不该当成出错停下来。
 */
export function isNetworkError(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  if (error.name === "TimeoutError" || error.name === "AbortError") return true;
  // fetch 连不上时抛的是 TypeError: fetch failed，真正的原因在 cause 里（ECONNRESET、ETIMEDOUT 这些）
  const cause = (error as { cause?: unknown }).cause;
  const text = `${error.message} ${cause instanceof Error ? cause.message : ""}`;
  return (
    error.name === "TypeError" &&
    /fetch failed|network|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|other side closed/i.test(
      text,
    )
  );
}

/** 被拦或者页面不存在、脚本停下之后，告诉使用者该怎么办。脚本最外层的 catch 里调用。 */
export function reportBlocked(error: unknown): void {
  if (error instanceof NotFoundError) {
    console.error(`\n${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (!(error instanceof BlockedError)) return;
  console.error(`\n${error.message}`);
  console.error("已导入的都在库里了。建议过几个小时再运行一次，会从停下的地方继续。");
  process.exitCode = 1;
}
