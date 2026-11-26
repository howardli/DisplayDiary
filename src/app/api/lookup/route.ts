import { getSession } from "@/lib/auth";
import { getCategory } from "@/lib/categories/registry";
import { lookupEditions, lookupWorks } from "@/lib/items/queries";
import { getDefaultSpaceId } from "@/lib/spaces";

/**
 * 录入时按标题联想已经录过的版本和作品。
 * kind=editions 配合 category 参数，kind=works 可以配合 exclude 参数排除某个作品。
 */
export async function GET(request: Request) {
  if (!(await getSession())) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const q = params.get("q") ?? "";
  const spaceId = await getDefaultSpaceId();

  if (params.get("kind") === "works") {
    const works = await lookupWorks(spaceId, q, {
      category: params.get("category") ?? undefined,
      excludeId: params.get("exclude") ?? undefined,
    });
    return Response.json({ works });
  }

  const category = getCategory(params.get("category"));
  if (!category?.hasEdition) {
    return Response.json({ editions: [] });
  }
  const editions = await lookupEditions(spaceId, category.id, q);
  return Response.json({ editions });
}
