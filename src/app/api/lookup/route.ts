import { isUuid } from "@/lib/core/text";
import { currentSpace } from "@/lib/spaces/guard";
import { findTemplate, listTemplates } from "@/lib/templates/queries";
import { lookupWorks } from "@/lib/items/queries/lookup";
import { lookupWorkEditions } from "@/lib/items/queries/lookup-editions";
import type { LookupResponse } from "@/lib/api/lookup";

/**
 * 录入时用：按标题联想已经录过的作品，或者取出一个作品的全部版本。
 * kind=works 按标题找作品，可以配合 exclude 参数排除某个作品；kind=editions 配合 work 参数，给出那个作品的版本。
 * template 是模板的编号，联想只在按这个模板记的作品里找：一个类别一个模板，也就是只在这个类别录过的东西里找。
 * 不给 template 就在这个空间能用的所有模板里找，添加页跨类别搜索时用。
 * 显示用的文字（每个版本是哪一类、它的说明）都在这里算好，浏览器组件不用再认模板。
 */
export async function GET(request: Request) {
  const space = await currentSpace();
  if (!space) {
    return Response.json({ error: "请先登录" } satisfies LookupResponse, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const spaceId = space.spaceId;

  // 一个作品的全部版本，已经按这个人的习惯排好了序
  if (params.get("kind") === "editions") {
    const workId = params.get("work");
    const editions = workId && isUuid(workId) ? await lookupWorkEditions(spaceId, workId) : [];
    return Response.json({ editions } satisfies LookupResponse);
  }

  const q = params.get("q") ?? "";
  const requested = params.get("template");
  const templateIds = requested
    ? (await findTemplate(spaceId, requested))
      ? [requested]
      : []
    : (await listTemplates(spaceId)).map((template) => template.id);
  if (templateIds.length === 0) return Response.json({ works: [] } satisfies LookupResponse);

  const rawExclude = params.get("exclude");
  const works = await lookupWorks(spaceId, q, {
    templateIds,
    excludeId: rawExclude && isUuid(rawExclude) ? rawExclude : undefined,
  });
  return Response.json({ works } satisfies LookupResponse);
}
