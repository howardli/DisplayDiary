import { parseDoubanLink } from "@/lib/catalog/douban/link";
import { importDoubanLinkForApp } from "@/lib/catalog/douban/live-import";
import { currentSpace } from "@/lib/spaces/guard";
import { getEditionForForm } from "@/lib/items/queries/lookup-editions";
import type { CatalogImport } from "@/lib/api/catalog";

/**
 * 录入时用：贴来一个豆瓣的书或唱片的条目链接，把它收录进公共目录，回答可以直接选用的那个版本。
 * 目录里已经有了就不用去问豆瓣。现场查的规矩、开关和刹车都在 src/lib/catalog/douban/ 里。
 */
export async function POST(request: Request) {
  const space = await currentSpace();
  if (!space) {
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

  const result = await importDoubanLinkForApp(parsed.link);
  if (result.status === "blocked") {
    return Response.json({ status: "blocked", message: result.message } satisfies CatalogImport);
  }
  if (result.status === "not_found") {
    return Response.json({ status: "not_found" } satisfies CatalogImport);
  }

  // 收好了：把能直接选用的那个版本读出来，和联想列表里的一行是同一种数据
  const edition = await getEditionForForm(space.spaceId, result.outcome.editionId);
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
