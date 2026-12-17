// /api/lookup 的约定：录入时按名字、作者或者 ISBN 找已经录过的作品，或者取一个作品的全部版本。
// 这里是浏览器那一端（表单里的联想列表在用）；服务器那一端在 src/app/api/lookup/route.ts，两边认同一份数据结构。
import type { EditionLookup, WorkLookup } from "../items/types.ts";

/** 服务器答的话：问作品给 works，问版本给 editions；没登录时是一句说明。 */
export type LookupResponse =
  | { works: WorkLookup[] }
  | { editions: EditionLookup[] }
  | { error: string };

/**
 * 按打进来的一段字找作品：名字（标题、中文名、别名），或者基本信息里的文字（作者、艺术家、开发商这些）；
 * 打的是一串 ISBN 时，对上的排在最前面。
 * template 是模板的编号：只在按它记的作品里找，一个类别一个模板，也就是只在这个类别录过的东西里找；
 * 不给就在所有模板里找，每行后面标明是哪一类。exclude 是不列出来的那个作品，选关联时不列自己。
 * 没答上来（登录状态过期、断网）时当作没找到；断网时请求走不完，会抛出来，调用的一方自己接住（见 use-work-lookup.ts）。
 * signal 是调用的一方等不下去了时收回这次请求用的
 */
export async function fetchWorks(
  query: { q: string; template?: string; exclude?: string },
  signal?: AbortSignal,
): Promise<WorkLookup[]> {
  const params = new URLSearchParams({ kind: "works", q: query.q });
  if (query.template) params.set("template", query.template);
  if (query.exclude) params.set("exclude", query.exclude);
  const response = await fetch(`/api/lookup?${params}`, { signal });
  if (!response.ok) return [];
  const data = (await response.json()) as Partial<{ works: WorkLookup[] }>;
  return data.works ?? [];
}

/** 一个作品的全部版本，服务器已经按这个人的习惯排好了序。没答上来时抛出一句说明。 */
export async function fetchEditions(workId: string): Promise<EditionLookup[]> {
  const params = new URLSearchParams({ kind: "editions", work: workId });
  const response = await fetch(`/api/lookup?${params}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = (await response.json()) as Partial<{ editions: EditionLookup[] }>;
  return data.editions ?? [];
}
