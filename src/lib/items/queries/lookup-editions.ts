import "server-only";
// 录入时按版本查找：按编号读一个版本、读一个作品的全部版本（按这个人的习惯排好序）。
// 和作品联想（lookup.ts）拆成两个文件，各自管一层。只能在服务器端使用。
import { and, asc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../../db/index.ts";
import { editions, items, works } from "../../../db/schema.ts";
import type { TemplateDef } from "../../templates/definition.ts";
import { TemplateSet, templateOf } from "../../templates/model.ts";
import { listTemplates } from "../../templates/queries.ts";
import { editionSummary } from "../../templates/values.ts";
import { sourceOf } from "../source.ts";
import type { EditionLookup } from "../types.ts";
import { preferenceFields, sortVersions, valuesOf, type Preference } from "../version-order.ts";
import { coverId, editionVisibleToSpace, qualified, visibleToSpace, workCoverId } from "./sql.ts";

// 这个空间里有几个藏品在用这个版本。lookup.ts 算作品热度时也用这一段子查询，绝不把别的空间算进来
export const editionUseCount = (spaceId: string) => sql<number>`(
  select count(*)::int from ${items}
  where ${items.editionId} = ${editions.id} and ${items.spaceId} = ${spaceId}
)`;

// 同一张表再取一个别名，子查询里用它数“同一个作品下还有几个版本”。只能配合查询构造器用，直接拼进 sql 会只剩别名
const siblingEditions = alias(editions, "siblings");

// 一个作品最多读这么多个版本。实际用不到这么多，只是不让一次查询没有尽头
export const EDITIONS_PER_WORK = 200;

// 作品的图，给一个作品显示图时用
const workImage = () =>
  workCoverId(qualified(editions, "work_id"), qualified(works, "owner_space_id"));

/**
 * 录入表单和联想列表共用的查询：一个版本连同它的作品、封面和被引用的情况。
 * 每个版本的说明（比如“PS5 · 标准版”）要按它的模板算，所以要把这个空间的模板给进来。
 */
export async function editionRows(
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
      itemCount: editionUseCount(spaceId).as("item_count"),
      latestItemId: sql<string | null>`(
        select ${qualified(items, "id")} from ${items}
        where ${items.editionId} = ${editions.id} and ${items.spaceId} = ${spaceId}
        order by ${items.createdAt} desc
        limit 1
      )`,
      // 作品的图，给一个作品显示图时用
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
      // 版本的封面，版本没有时是作品的图（见 types.ts 的 EditionLookup）
      coverMediaId: row.ownCoverMediaId ?? row.workCoverMediaId,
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

/**
 * 这个人平时在这个模板下收什么样的：各平台、各地区、各介质在这个空间对应模板的藏品里各出现过几次。
 * 只看模板的 preference 里列的字段，见 src/lib/templates/definition.ts。
 */
async function editionPreferences(spaceId: string, template: TemplateDef): Promise<Preference[]> {
  const fields = preferenceFields(template);
  if (fields.length === 0) return [];

  // 只看同一个模板下的藏品，避免把别的模板的同名字段混进来
  const rows = await db
    .select({ attributes: editions.attributes })
    .from(items)
    .innerJoin(editions, eq(items.editionId, editions.id))
    .innerJoin(works, eq(editions.workId, works.id))
    .where(and(eq(items.spaceId, spaceId), eq(works.templateId, template.id)));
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
