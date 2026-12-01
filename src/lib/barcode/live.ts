// 现场查豆瓣的开关、节奏和刹车。服务器上一个进程一份，重新启动就清零。
//
// 豆瓣没有开放的接口，也不允许抓取。录入时按 ISBN 现场查书、贴链接收录书和唱片，都是个人使用下的灰色做法，
// 所以规矩和导入脚本一样：一次一个请求，被拦了就停一段时间，不绕。扫码和贴链接排的是同一个队。

// 被拦之后这么久不再请求
const COOLDOWN_MS = 2 * 60 * 60 * 1000;

let blockedUntil = 0;
let queue: Promise<unknown> = Promise.resolve();

/** 现在不能去豆瓣查的原因：设置里关掉了（off），或者刚被拦过、还在歇（blocked）。能查时是 null。 */
export function doubanPausedReason(): "off" | "blocked" | null {
  if (process.env.DOUBAN_LIVE_LOOKUP === "0") return "off";
  return Date.now() < blockedUntil ? "blocked" : null;
}

/** 现在能不能去豆瓣查。DOUBAN_LIVE_LOOKUP=0 关掉，或者刚被拦过，都不查。 */
export function doubanLiveAvailable(): boolean {
  return doubanPausedReason() === null;
}

/** 豆瓣拒绝了请求：接下来两个小时不再去查。 */
export function noteBlocked(): void {
  blockedUntil = Date.now() + COOLDOWN_MS;
}

/**
 * 一件一件地做：前一件做完了才开始下一件。
 * 同时扫了好几本书也只会一个一个去查，不会一下子发出去好几个请求。
 */
export function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const turn = queue.then(task);
  // 这一件失败不影响下一件，所以把失败吞掉再接下去
  queue = turn.catch(() => {});
  return turn;
}
