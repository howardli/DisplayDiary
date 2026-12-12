// 现场去豆瓣查条目时的开关、节奏和刹车：一次只发一个请求、被拦了就歇两个小时，不绕。
// 服务器上一个进程一份，重新启动就清零。脚本的等待节奏也共用这里的常量。

/** 每次请求豆瓣页面之前随机等的区间（毫秒），导入脚本和现场查共用这一份。 */
export const PAGE_PACE: readonly [number, number] = [4000, 6000];

/** 被豆瓣拦下之后歇几小时。界面提示和脚本的等待时长都从这里算。 */
export const COOLDOWN_HOURS = 2;
export const COOLDOWN_MS = COOLDOWN_HOURS * 60 * 60 * 1000;

/** 豆瓣或者图片服务器发 HTTP 请求的超时时间（毫秒）。 */
export const FETCH_TIMEOUT_MS = 30_000;

/** 串行队列里最多排多少个现场收录请求，超了立刻拒绝，避免恶意刷接口拖垮服务器。 */
export const MAX_QUEUE_DEPTH = 20;

/** 排队已满时抛出，让调用方立刻返回“稍后再试”。 */
export class QueueFullError extends Error {
  constructor() {
    super("正在收录的链接较多，请稍后再试。");
    this.name = "QueueFullError";
  }
}

/** 等一会儿（毫秒）。 */
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

let blockedUntil = 0;
let queue: Promise<unknown> = Promise.resolve();
let queued = 0;

/** 现在不能去豆瓣查的原因：设置里关掉了（off），或者刚被拦过、还在歇（blocked）。能查时是 null。 */
export function doubanPausedReason(): "off" | "blocked" | null {
  if (process.env.DOUBAN_LIVE_LOOKUP === "0") return "off";
  return Date.now() < blockedUntil ? "blocked" : null;
}

/** 豆瓣拒绝了请求：接下来一段时间内不再去查。 */
export function noteBlocked(): void {
  blockedUntil = Date.now() + COOLDOWN_MS;
}

/**
 * 一件一件地做：前一件做完了才开始下一件，且总排队数不超过 MAX_QUEUE_DEPTH。
 * 同时贴了好几个链接也只会一个一个去查，不会一下子发出去好几个请求。
 */
export function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  if (queued >= MAX_QUEUE_DEPTH) return Promise.reject(new QueueFullError());
  queued += 1;
  const turn = queue.then(task).finally(() => {
    queued = Math.max(0, queued - 1);
  });
  // 这一件失败不影响下一件，所以把失败吞掉再接下去
  queue = turn.catch(() => {});
  return turn;
}
