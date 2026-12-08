import "server-only";
// 录入时找现成的作品和版本：标题框的联想列表、“你手里的是哪一个”那一步、从别处带着编号过来时读一个。只能在服务器端使用。
// 打的字按标题、中文名、别名找，基本信息里的文字（作者、艺术家、开发商这些）也找；打的是一串 ISBN 时先精确找（都见 match.ts）。
// 显示用的文字（每个版本是哪一类、它的说明、这一行是按什么找到的）都在这里算好，浏览器组件不用再认模板。
import { and, asc, eq, ilike, inArray, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../../db/index.ts";
import { editions, items, works } from "../../../db/schema.ts";
import { normalizeIsbn } from "../../core/isbn.ts";
import { TemplateSet, templateOf } from "../../templates/model.ts";
import { listTemplates } from "../../templates/queries.ts";
import { preferenceFields, sortVersions, valuesOf, type Preference } from "../version-order.ts";
import { QUERY_MAX } from "../filters.ts";
import { sourceOf, type Source } from "../source.ts";
import type { EditionLookup, WorkLookup } from "../types.ts";
import { matchedBasic } from "../lookup-match.ts";
import {
  aliasText,
  byTitle,
  coverId,
  editionVisibleToSpace,
  qualified,
  visibleToSpace,
  workCoverId,
} from "./sql.ts";
import { basicMatch, editionsByIsbn } from "./match.ts";
import { escapeLike } from "../../core/text.ts";
import { editionSummary } from "../../templates/values.ts";
import type { TemplateDef } from "../../templates/definition.ts";

// 有几个藏品在用这个版本。
const useCount = sql<number>`(
  select count(*)::int from ${items} where ${items.editionId} = ${editions.id}
)`;
// 带上名字的那个，放在查询列表里
const itemCount = useCount.as("item_count");

// 同一张表再取一个别名，子查询里用它数“同一个作品下还有几个版本”。只能配合查询构造器用，直接拼进 sql 会只剩别名
const siblingEditions = alias(editions, "siblings");

// 一个作品最多读这么多个版本。实际用不到这么多，只是不让一次查询没有尽头
const EDITIONS_PER_WORK = 200;

// 版本的封面，版本没有时是作品的图
const workImage = () => workCoverId(qualified(editions, "work_id"), qualified(works, "owner_space_id"));
const lookupCover = sql<string | null>`coalesce(
  ${coverId(qualified(editions, "id"))},
  ${workImage()}
)`.as("lookup_cover_media_id");

// 录入表单和联想列表共用的查询：一个版本连同它的作品、封面和被引用的情况。
// 每个版本的说明（比如“PS5 · 标准版”）要按它的模板算，所以要把这个空间的模板给进来。
async function editionRows(
  spaceId: string,
  where: SQL[],
  orderBy: SQL[],
  limit: number,
  templates: TemplateSet,
): Promise<EditionLookup[]> {
  const rows = await db
    .select({
      editionId: editions.id,
      editionAttributes: editions.attributes,
      workId: works.id,
      workTitle: works.title,
      workAttributes: works.attributes,
      workChineseName: works.chineseName,
      workAliases: works.aliases,
      templateId: works.templateId,
      itemCount,
      latestItemId: sql<string | null>`(
        select ${qualified(items, "id")} from ${items}
        where ${items.editionId} = ${editions.id} and ${items.spaceId} = ${spaceId}
        order by ${items.createdAt} desc
        limit 1
      )`,
      coverMediaId: lookupCover,
      workCoverMediaId: workImage().as("work_cover_media_id"),
      // 版本自己的封面。只能配合查询构造器用，直接拼进 sql 会只剩别名
      ownCoverMediaId: coverId(qualified(editions, "id")).as("own_cover_media_id"),
      // 同一个作品下、这个空间能选的版本有几个。子查询里要再读一次 editions，所以给它起个别名
      siblings: sql<number>`(${db
        .select({ total: sql<number>`count(*)::int` })
        .from(siblingEditions)
        .where(
          and(
            eq(siblingEditions.workId, editions.workId),
            or(eq(siblingEditions.ownerSpaceId, spaceId), isNull(siblingEditions.ownerSpaceId)),
          ),
        )
        .getSQL()})`.as("siblings"),
      workOwnerId: works.ownerSpaceId,
      editionOwnerId: editions.ownerSpaceId,
    })
    .from(editions)
    .innerJoin(works, eq(editions.workId, works.id))
    .where(and(...where))
    .orderBy(...orderBy)
    .limit(limit);

  return rows.map((row) => {
    const template = templates.get(row.templateId);
    const attributes = row.editionAttributes ?? {};
    return {
      editionId: row.editionId,
      editionAttributes: attributes,
      workId: row.workId,
      workTitle: row.workTitle,
      workAttributes: row.workAttributes ?? {},
      workChineseName: row.workChineseName ?? null,
      workAliases: row.workAliases ?? [],
      templateId: row.templateId,
      templateName: template?.name ?? "",
      summary: template ? editionSummary(templateOf(template)!, attributes) : "",
      itemCount: row.itemCount,
      latestItemId: row.latestItemId,
      coverMediaId: row.coverMediaId,
      siblings: row.siblings,
      workCoverMediaId: row.workCoverMediaId,
      ownCoverMediaId: row.ownCoverMediaId,
      source: sourceOf(row.editionOwnerId),
      workSource: sourceOf(row.workOwnerId),
    };
  });
}

/** 按编号找一个可以选用的版本。从别处带着版本的编号过来时用，比如从添加页搜到了一个。 */
export async function getEditionForForm(
  spaceId: string,
  editionId: string,
): Promise<EditionLookup | null> {
  const templates = new TemplateSet(await listTemplates(spaceId));
  const [row] = await editionRows(
    spaceId,
    [visibleToSpace(spaceId), editionVisibleToSpace(spaceId), eq(editions.id, editionId)],
    [],
    1,
    templates,
  );
  return row ?? null;
}

// 作品本身，不带版本的情况
interface WorkBase {
  workId: string;
  title: string;
  // 作品的中文名和别名，显示在标题下面。没有中文名的是 null，没有别名的是空数组
  chineseName: string | null;
  aliases: string[];
  // 作品按哪个模板记的
  templateId: string;
  // 模板的名字。跨着所有模板找的时候，联想列表里用它标明是哪一类
  templateName: string;
  // 作品自己填的信息，比如艺术家、作者
  attributes: Record<string, unknown>;
  // 作品的图：它最早的那个有封面的版本上的封面（见 coverEdition），没有时是 null
  coverMediaId: string | null;
  // 东西的来源：目录的只能引用，不能改；自己录的能改
  source: Source;
}

// 作品连同它的图。这条查询只查作品一张表，所以子查询里的表名、列名都要写全
const workCover = workCoverId(qualified(works, "id"), qualified(works, "owner_space_id"));

// 只查作品一张表，按给出的条件取前几个
async function workRows(
  where: SQL[],
  limit: number,
  templates: TemplateSet,
): Promise<WorkBase[]> {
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
  where: SQL[] = [],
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
  { templateIds, excludeId, limit = 8 }: {
    templateIds?: readonly string[];
    excludeId?: string;
    limit?: number;
  } = {},
): Promise<WorkLookup[]> {
  const templates = new TemplateSet(await listTemplates(spaceId));
  const title = query.trim().slice(0, QUERY_MAX);
  const where: SQL[] = [visibleToSpace(spaceId)];
  if (title) {
    const pattern = `%${escapeLike(title)}%`;
    const inScope = (templateIds ?? templates.list.map((template) => template.id)).flatMap(
      (id) => templates.def(id) ?? [],
    );
    const byName = [ilike(works.title, pattern), ilike(aliasText(), pattern)];
    const byBasic = basicMatch(inScope, pattern);
    where.push(sql`(${sql.join(byBasic ? [...byName, byBasic] : byName, sql` or `)})`);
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
  const used = sql<number>`coalesce(max(${useCount}), 0)`;
  // 在它那个模板里排第几热门。热度的中位数是书四千多、唱片两千多、游戏三个，几个模板之间没法直接比
  const hot = sql<number>`row_number() over (partition by ${works.templateId} order by ${works.popularity} desc nulls last, ${byTitle(works.title)})`;
  const ranked = await db
    .select({ workId: works.id })
    .from(works)
    .leftJoin(editions, and(eq(editions.workId, works.id), editionVisibleToSpace(spaceId)))
    .where(and(...where))
    .groupBy(works.id, works.templateId, works.popularity, works.title)
    .orderBy(
      sql`${used} desc`,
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

/**
 * 这个人平时收什么样的：各平台、各地区、各介质在这个空间的藏品里各出现过几次。
 * 只看模板的 preference 里列的字段，见 src/lib/templates/definition.ts。
 */
async function editionPreferences(spaceId: string, template: TemplateDef): Promise<Preference[]> {
  const fields = preferenceFields(template);
  if (fields.length === 0) return [];

  // 这个人每一件藏品所在的版本
  const rows = await db
    .select({ attributes: editions.attributes })
    .from(items)
    .innerJoin(editions, eq(items.editionId, editions.id))
    .where(eq(items.spaceId, spaceId));
  return fields.map((field) => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      for (const value of valuesOf(field, row.attributes ?? {})) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    }
    return { field, counts };
  });
}

/**
 * 一样东西在这个空间里可以选的全部版本，排好了序：目录里的在前，自己填的在后；
 * 各组里先用过的，再按这个人平时收得多的，最后按录入的先后。
 * 录入时“你手里的是哪一个”那一步用它。
 */
export async function lookupWorkEditions(spaceId: string, workId: string): Promise<EditionLookup[]> {
  const templates = new TemplateSet(await listTemplates(spaceId));
  const rows = await editionRows(
    spaceId,
    [visibleToSpace(spaceId), editionVisibleToSpace(spaceId), eq(editions.workId, workId)],
    [asc(editions.createdAt)],
    EDITIONS_PER_WORK,
    templates,
  );
  const [first] = rows;
  if (!first) return [];
  const template = templates.def(first.templateId);
  const preferences = template ? await editionPreferences(spaceId, template) : [];
  // 目录里的版本是标准资料，排在自己填的前面，一眼分得开
  const catalog = rows.filter((edition) => edition.source === "catalog");
  const own = rows.filter((edition) => edition.source === "own");
  return [...sortVersions(catalog, preferences), ...sortVersions(own, preferences)];
}
