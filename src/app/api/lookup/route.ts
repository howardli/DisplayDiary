import { findCategory } from "@/lib/categories/queries";
import { STANDARD_TEMPLATE_IDS } from "@/lib/categories/registry";
import { getSession } from "@/lib/auth";
import { lookupEditions, lookupWorks } from "@/lib/items/queries";
import { getDefaultSpaceId } from "@/lib/spaces";

/**
 * 录入时按标题联想已经录过的版本和作品。
 * kind=editions 找版本，kind=works 找作品，可以配合 exclude 参数排除某个作品。
 * category 是类别的编号，联想按它用的字段模板来找，所以自己新建的类别也能搜到目录里的东西。
 * 不给 category 就在所有标品里找，添加页跨类别搜索时用。
 */
export async function GET(request: Request) {
  if (!(await getSession())) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const q = params.get("q") ?? "";
  const spaceId = await getDefaultSpaceId();

  const requested = params.get("category");
  const category = requested ? await findCategory(spaceId, requested) : null;
  if (requested && !category) return Response.json({ editions: [], works: [] });
  const templates = category ? [category.template] : [...STANDARD_TEMPLATE_IDS];

  if (params.get("kind") === "works") {
    const works = await lookupWorks(spaceId, q, {
      templates,
      excludeId: params.get("exclude") ?? undefined,
    });
    return Response.json({ works });
  }

  const editions = await lookupEditions(spaceId, templates, q);
  return Response.json({ editions });
}
