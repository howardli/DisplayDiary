import { getSession } from "@/lib/auth/session";
import { db } from "@/db/index";
import { parseDoubanLink } from "@/lib/catalog/douban/link";
import { doubanPausedReason, noteBlocked, oneAtATime } from "@/lib/catalog/douban/live";
import { findImportedByLink, importByLink } from "@/lib/catalog/douban/subject";
import { ensureDefaultSpaceId } from "@/lib/spaces/mutations";
import { getEditionForForm } from "@/lib/items/queries/lookup";
import type { CatalogImport } from "@/lib/api/catalog";

// 现在不去问豆瓣的原因，界面上照这句话说
const PAUSED_MESSAGE = {
  off: "已经关掉了联网查豆瓣（DOUBAN_LIVE_LOOKUP=0），只能在目录里找。",
  blocked: "豆瓣刚才拒绝了访问，两个小时之内不再去问它。过几个小时再贴一次这个链接就能收录。",
} as const;

/**
 * 录入时用：贴来一个豆瓣的书或唱片的条目链接，把它收录进公共目录，回答可以直接选用的那个版本。
 * 目录里已经有了就不用去问豆瓣。要去问时守着现场查的规矩（见 src/lib/catalog/douban/live.ts）：
 * 一次一个，被拦了就停下，两个小时之内不再去。
 */
export async function POST(request: Request) {
  if (!(await getSession())) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const parsed = typeof body?.url === "string" ? parseDoubanLink(body.url) : null;
  if (!parsed?.ok) {
    return Response.json(
      {
        status: "error",
        message:
          parsed?.reason === "unsupported" ? "豆瓣的地址只认书和唱片的条目页。" : "这不是豆瓣的链接。",
      } satisfies CatalogImport,
      { status: 400 },
    );
  }
  const link = parsed.link;
  const spaceId = await ensureDefaultSpaceId();

  // 目录里有了就不去问豆瓣，也不受“刚被拦过、歇一会儿”的限制
  const already = await findImportedByLink(db, link);
  if (!already) {
    const paused = doubanPausedReason();
    if (paused) return Response.json({ status: "blocked", message: PAUSED_MESSAGE[paused] } satisfies CatalogImport);
  }

  const result = await oneAtATime(() => importByLink(db, link));
  if (result.status === "blocked") {
    noteBlocked();
    return Response.json({
      status: "blocked",
      // result.message 里是状态码和最后停下的地址
      message: `${result.message}多半是刚才查得太多。过几个小时再贴一次这个链接就能收录。`,
    } satisfies CatalogImport);
  }
  if (result.status === "not_found") {
    return Response.json({ status: "not_found" } satisfies CatalogImport);
  }

  // 收好了：把能直接选用的那个版本读出来，和联想列表里的一行是同一种数据
  const edition = await getEditionForForm(spaceId, result.outcome.editionId);
  if (!edition) {
    return Response.json({
      status: "error",
      message: "已经收录进目录了，但是没有读出来。刷新一下再试。",
    } satisfies CatalogImport);
  }
  const answer: CatalogImport = result.outcome.created
    ? { status: "imported", edition, coverMissing: result.coverMissing }
    : { status: "existing", edition, coverMissing: result.coverMissing };
  return Response.json(answer);
}
