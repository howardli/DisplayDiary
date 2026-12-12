import "server-only";
// 给 /api/catalog 接口用的现场收录入口：连库、检查开关和刹车、串行去豆瓣查。只能在服务器端使用。
// 路由文件（src/app/api/catalog/route.ts）只管认参数、认登录和拼 HTTP 回答，不直接碰数据库。
import { db } from "../../../db/index.ts";
import type { DoubanLink } from "./link.ts";
import type { LiveImport } from "./live.ts";
import { findImportedByLink, importByLink } from "./subject.ts";
import {
  COOLDOWN_HOURS,
  QueueFullError,
  doubanPausedReason,
  noteBlocked,
  oneAtATime,
} from "./throttle.ts";

// 现在不去问豆瓣的原因，界面上照这句话说
const PAUSED_MESSAGE = {
  off: "已经关掉了联网查豆瓣（DOUBAN_LIVE_LOOKUP=0），只能在目录里找。",
  blocked: `豆瓣刚才拒绝了访问，${COOLDOWN_HOURS} 个小时之内不再去问它。过几个小时再贴一次这个链接就能收录。`,
} as const;

/**
 * 网站接口现场收录一个豆瓣条目链接：
 * 目录里已经有了直接返回（不跟着排队）；没有时按开关、刹车和串行队列去豆瓣拉，被拦后记下冷却时间。
 */
export async function importDoubanLinkForApp(link: DoubanLink): Promise<LiveImport> {
  // 目录里有了就不去问豆瓣，也不受冷却和排队影响
  const already = await findImportedByLink(db, link);
  if (already) return { status: "found", outcome: already, coverMissing: false };

  const paused = doubanPausedReason();
  if (paused) return { status: "blocked", message: PAUSED_MESSAGE[paused] };

  try {
    const result = await oneAtATime(async () => {
      // 排队期间可能前一条已经收录了同一个链接，或者触发了冷却刹车：轮到自己时再复核一遍
      const cached = await findImportedByLink(db, link);
      if (cached) return { status: "found", outcome: cached, coverMissing: false } satisfies LiveImport;
      const nowPaused = doubanPausedReason();
      if (nowPaused) return { status: "blocked", message: PAUSED_MESSAGE[nowPaused] } satisfies LiveImport;
      const fetched = await importByLink(db, link);
      if (fetched.status === "blocked") {
        noteBlocked();
        return {
          status: "blocked",
          // fetched.message 里是状态码和最后停下的地址
          message: `${fetched.message}多半是刚才查得太多。过几个小时再贴一次这个链接就能收录。`,
        } satisfies LiveImport;
      }
      return fetched;
    });
    return result;
  } catch (error) {
    if (error instanceof QueueFullError) {
      return { status: "blocked", message: error.message };
    }
    throw error;
  }
}
