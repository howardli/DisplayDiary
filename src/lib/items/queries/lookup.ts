import "server-only";
// 录入时按关键字联想作品、或按编号读一个作品（版本层查询在同目录 lookup-editions.ts）。只能在服务器端使用。
// 打的字按标题、中文名、别名找，基本信息里的文字（作者、艺术家、开发商这些）也找；打的是一串 ISBN 时先精确找（都见 match.ts）。
// 显示用的文字（每个版本是哪一类、它的说明、这一行是按什么找到的）都在这里算好，浏览器组件不用再认模板。
import { and, asc, eq, inArray, notInArray, sql, type SQL } from "drizzle-orm";
import { byTitle } from "../../../db/helpers.ts";
import { db } from "../../../db/index.ts";
import { editions, works } from "../../../db/schema.ts";
import { normalizeIsbn } from "../../core/isbn.ts";
import { TemplateSet } from "../../templates/model.ts";
import { listTemplates } from "../../templates/queries.ts";
import { QUERY_MAX } from "../filters.ts";
import { matchedBasic } from "../lookup-match.ts";
import { parseSearchQuery } from "../search.ts";
import { sourceOf } from "../source.ts";
import type { EditionLookup, WorkCore, WorkLookup } from "../types.ts";
import { EDITIONS_PER_WORK, editionRows, editionUseCount } from "./lookup-editions.ts";
import { basicMatch, editionsByIsbn } from "./match.ts";
import { workMatchRank, workSearchMatch } from "./search-sql.ts";
import {
  editionVisibleToSpace,
  qualified,
  visibleToSpace,
  workCoverId,
} from "./sql.ts";

// 作品连同它的图。这条查询只查作品一张表，所以子查询里的表名、列名都要写全
const workCover = workCoverId(qualified(works, "id"), qualified(works, "owner_space_id"));

// 只查作品一张表，按给出的条件取前几个
async function workRows(
  where: SQL[],
  limit: number,
  templates: TemplateSet,
): Promise<WorkCore[]> {
  const rows = await db
    .select({
      workId: works.id,
      title: works.title,
      chineseName: works.chineseName,
      aliases: works.aliases,
      templateId: works.templateId,
      attributes: works.attributes,
      coverMediaId: workCover.as("cover_media_id"),
      ownerId: works.ownerSpaceId,
    })
    .from(works)
    .where(and(...where))
    .limit(limit);
  return rows.map((row) => {
    const { ownerId, ...rest } = row;
    return {
      ...rest,
      templateName: templates.get(row.templateId)?.name ?? "",
      attributes: row.attributes ?? {},
      chineseName: row.chineseName ?? null,
      aliases: row.aliases ?? [],
      source: sourceOf(ownerId),
    };
  });
}

/**
 * 这些作品连同它们的版本：数一数各有几个版本、几件藏品在用；只有一个版本时把它带上，点一下就能选。
 * 有作品就有版本：建作品时一定建版本（没带版本信息的是默认版本），所以每个作品至少数出一个。
 * 顺序和给出的 workIds 一样。where 是挑作品的条件，比如这个空间能不能看到它。
 * pinned 是按 ISBN 对上的那几样（见 lookupWorks）：作品编号对着对上的那一版，带出来放在 isbnEdition 上。
 */
async function withEditions(
  spaceId: string,
  workIds: string[],
  templates: TemplateSet,
  where: SQL[],
  pinned: ReadonlyMap<string, string> = new Map(),
): Promise<WorkLookup[]> {
  if (workIds.length === 0) return [];
  const [rows, versions] = await Promise.all([
    workRows([...where, inArray(works.id, workIds)], workIds.length, templates),
    editionRows(
      spaceId,
      // 只数这个空间能选的版本：别人自己填在同一个作品下的版本不算
      [inArray(editions.workId, workIds), editionVisibleToSpace(spaceId)],
      [asc(editions.createdAt)],
      EDITIONS_PER_WORK,
      templates,
    ),
  ]);
  const byId = new Map(rows.map((row) => [row.workId, row]));
  const mine = new Map<string, EditionLookup[]>();
  for (const version of versions) {
    const list = mine.get(version.workId);
    if (list) list.push(version);
    else mine.set(version.workId, [version]);
  }

  return workIds.flatMap((workId): WorkLookup[] => {
    const work = byId.get(workId);
    if (!work) return [];
    const list = mine.get(workId) ?? [];
    return [
      {
        ...work,
        editionCount: list.length,
        itemCount: list.reduce((sum, version) => sum + version.itemCount, 0),
        onlyEdition: list.length === 1 ? list[0] : undefined,
        ...(pinned.has(workId) && {
          isbnEdition: list.find((edition) => edition.editionId === pinned.get(workId)),
        }),
      },
    ];
  });
}

/**
 * 按打进来的一段字找作品，录入时用来选：只有一个版本的，点一下就选中它；有多个的，进表单再选是哪一个。选关联作品时也用它。
 * 找的是这几处：标题、中文名、别名，和基本信息里的文字字段（见 match.ts 的 basicMatch）。
 * 打的字收拾出来是一个 ISBN 时（见 normalizeIsbn），先按 ISBN 精确找，对上的排在最前面，带着对上的那一版（isbnEdition）；
 * 名字对不上、按基本信息找到的，带着是哪一项（matchedBasic，见 lookup-match.ts）。
 * templateIds 限定在哪几个模板里找，不给就在所有模板里找。
 * 自己的藏品用得多的作品在前。其次是热门的：只在一个模板里找时按热度排；跨着几个模板找时（添加页的搜索）
 * 按它在它那个模板里排第几热门排：豆瓣的评价人数和 LaunchBox 的评分数不是一个尺度，直接比热度的话游戏永远排在后面。
 */
export async function lookupWorks(
  spaceId: string,
  query: string,
  {
    templateIds,
    excludeId,
    limit = 8,
  }: {
    templateIds?: readonly string[];
    excludeId?: string;
    limit?: number;
  } = {},
): Promise<WorkLookup[]> {
  const templates = new TemplateSet(await listTemplates(spaceId));
  const title = query.trim().slice(0, QUERY_MAX);
  const parsed = parseSearchQuery(title);
  const where: SQL[] = [visibleToSpace(spaceId)];
  let matchRank: SQL | undefined;
  if (parsed.tokens.length > 0) {
    const inScope = (templateIds ?? templates.list.map((template) => template.id)).flatMap(
      (id) => templates.def(id) ?? [],
    );
    const byName = workSearchMatch(parsed);
    const byBasic = basicMatch(inScope, parsed);
    where.push(byBasic ? sql`(${byName} or ${byBasic})` : byName);
    matchRank = workMatchRank(parsed, byName);
  }
  if (templateIds?.length) where.push(inArray(works.templateId, [...templateIds]));
  if (excludeId) where.push(sql`${works.id} <> ${excludeId}`);

  // 打的是一串 ISBN：先精确找，对上的排在最前面。同一个作品对上了不止一版的取头一个，下面按名字、基本信息找的不再重复列它们
  const pinned = new Map<string, string>();
  const isbn = normalizeIsbn(title);
  const scope = { templateIds, excludeId };
  for (const { workId, editionId } of isbn ? await editionsByIsbn(spaceId, isbn, scope) : []) {
    if (!pinned.has(workId)) pinned.set(workId, editionId);
  }
  if (pinned.size > 0) where.push(notInArray(works.id, [...pinned.keys()]));

  // 用得多是指它的版本里被自己的藏品用得最多的那个
  const used = sql<number>`coalesce(max(${editionUseCount(spaceId)}), 0)`;
  // 在它那个模板（与同一相关度档位）里排第几热门。热度的中位数是书四千多、唱片两千多、游戏三个，几个模板之间没法直接比
  const hot = matchRank
    ? sql<number>`row_number() over (partition by ${works.templateId}, ${matchRank} order by ${works.popularity} desc nulls last, ${byTitle(works.title)})`
    : sql<number>`row_number() over (partition by ${works.templateId} order by ${works.popularity} desc nulls last, ${byTitle(works.title)})`;
  const ranked = await db
    .select({ workId: works.id })
    .from(works)
    .leftJoin(editions, and(eq(editions.workId, works.id), editionVisibleToSpace(spaceId)))
    .where(and(...where))
    .groupBy(works.id, works.templateId, works.popularity, works.title)
    .orderBy(
      sql`${used} desc`,
      ...(matchRank ? [sql`${matchRank} asc`] : []),
      ...(templateIds && templateIds.length > 1 ? [sql`${hot} asc`] : []),
      sql`${works.popularity} desc nulls last`,
      byTitle(works.title),
    )
    .limit(Math.max(limit - pinned.size, 0));
  const found = await withEditions(
    spaceId,
    [...pinned.keys(), ...ranked.map((work) => work.workId)],
    templates,
    [visibleToSpace(spaceId)],
    pinned,
  );
  // 名字对不上、按基本信息找到的：说一声是哪一项，不然看的人不知道它为什么在这儿
  return found.map((work) => ({
    ...work,
    matchedBasic: matchedBasic(templates.def(work.templateId), work, title),
  }));
}

/** 按编号找一个可以选用的作品，连同它有几个版本。从别处带着作品的编号过来时用，比如从添加页搜到了一个。 */
export async function getWorkForForm(
  spaceId: string,
  workId: string,
): Promise<WorkLookup | null> {
  const templates = new TemplateSet(await listTemplates(spaceId));
  const [row] = await withEditions(spaceId, [workId], templates, [visibleToSpace(spaceId)]);
  return row ?? null;
}
