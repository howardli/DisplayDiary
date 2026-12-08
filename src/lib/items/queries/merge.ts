import "server-only";
// 自己录的一样东西，可能就是已经有的另一样东西：目录里后来收录了，或者自己录重了。这里只管找。
// 找到了，挂着它的藏品上一直提示，点了“并过去”才并（见 mutations.ts 的 mergeOwnThing）。
// 比法本身在不连数据库的 src/lib/works/same-thing.ts 里。只能在服务器端使用。
import { and, asc, count, desc, eq, ilike, inArray, isNull, ne, or, type SQL } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { editions, externalIds, items, works, type Work } from "../../../db/schema.ts";
import { ISBN_SOURCE } from "../../core/isbn.ts";
import { escapeLike } from "../../core/text.ts";
import { TemplateSet } from "../../templates/model.ts";
import { listTemplates } from "../../templates/queries.ts";
import { attrLabel, editionSummary } from "../../templates/values.ts";
import type { Attributes } from "../../templates/validation.ts";
import type { TemplateDef } from "../../templates/definition.ts";
import {
  chunkSpellings,
  codeOf,
  sameThing,
  titleChunks,
  type ThingLike,
} from "../../works/same-thing.ts";
import { sourceOf } from "../source.ts";
import type { MergeCandidate } from "../types.ts";
import { aliasText, editionVisibleToSpace } from "./sql.ts";

/** 认亲要用的几项：作品的名字和基本信息，加上归不归这个空间。 */
export type TwinWork = Pick<
  Work,
  "id" | "title" | "templateId" | "attributes" | "chineseName" | "aliases" | "ownerSpaceId"
>;

const twinColumns = {
  id: works.id,
  title: works.title,
  templateId: works.templateId,
  attributes: works.attributes,
  chineseName: works.chineseName,
  aliases: works.aliases,
  ownerSpaceId: works.ownerSpaceId,
} as const;

// 提示里最多列几样。同一本书在目录里有几个条目就是几样，再多也难得挑，先列最热门的这些
const MAX_CANDIDATES = 8;

// 认亲用的那样东西：标题、基本信息，加上别的叫法（中文名和别名）。
// 别的叫法主要在目录里的作品上有用：手填的是中文的游戏名，目录里的作品记的是英文原名，靠它才认得出来
const thingOf = (work: TwinWork): ThingLike => ({
  title: work.title,
  attributes: work.attributes ?? {},
  names: [work.chineseName, ...(work.aliases ?? [])].filter(
    (name): name is string => typeof name === "string" && name !== "",
  ),
});

/**
 * 按一个名字粗筛：名字拆成一段一段，每一段都要在标题里出现（标点写法不一样的也找得到）；
 * 太短、拆不出一段的（“三体”）按整个名字找。只是粗筛，到底是不是同一样东西看 sameThing。
 */
const titled = (name: string): SQL | undefined => {
  const chunks = titleChunks(name);
  return chunks.length > 0
    ? and(
        ...chunks.map((chunk) =>
          or(
            ...chunkSpellings(chunk).map((spelling) =>
              ilike(works.title, `%${escapeLike(spelling)}%`),
            ),
          ),
        ),
      )
    : ilike(works.title, escapeLike(name));
};

/**
 * 自己录的一样东西，可能就是已经有的哪几样。只找同一个模板的，目录里的和这个空间自己录的都算。
 * 两条路：按规矩是同一样东西的（书看名字和作者、唱片看名字和表演者、游戏只看名字，见 sameThing）；
 * 自己录的版本上写了 ISBN 的，有 ISBN 一样的版本的也算。ISBN 一样的排在前面，其余按热门排。
 * 交回的每一样带着说一句用的文字。找不到时是空的。
 */
export async function findMergeCandidates(spaceId: string, own: TwinWork): Promise<MergeCandidate[]> {
  const template = new TemplateSet(await listTemplates(spaceId)).def(own.templateId);
  // 模板已经不在了（正常情况下删不掉还有东西在用的模板）：没法比
  if (!template) return [];
  const mine = thingOf(own);

  // ---------- 按规矩找 ----------
  // 别名那一列没有索引，每次整张表扫一遍（见 items/queries/sql.ts 的 aliasText）。只有自己录的东西才走到这儿，不多
  const twins = await db
    .select(twinColumns)
    .from(works)
    .where(
      and(
        or(isNull(works.ownerSpaceId), eq(works.ownerSpaceId, spaceId)),
        eq(works.templateId, own.templateId),
        ne(works.id, own.id),
        or(titled(own.title), ilike(aliasText(), `%${escapeLike(own.title)}%`)),
      ),
    )
    .orderBy(desc(works.popularity), asc(works.createdAt), asc(works.id));
  const found = new Map<string, TwinWork>();
  for (const twin of twins) {
    if (sameThing(template, mine, thingOf(twin))) found.set(twin.id, twin);
  }

  // ---------- 按 ISBN 找 ----------
  const withIsbn = new Set<string>();
  for (const twin of await twinsByIsbn(spaceId, own)) {
    withIsbn.add(twin.id);
    if (!found.has(twin.id)) found.set(twin.id, twin);
  }
  if (found.size === 0) return [];

  // ISBN 一样的在前，其余保持着按热门排的先后
  const ordered = [
    ...[...withIsbn].filter((id) => found.has(id)),
    ...[...found.keys()].filter((id) => !withIsbn.has(id)),
  ].slice(0, MAX_CANDIDATES);

  // ---------- 每一样说一句：基本信息、版本的说明、这个空间里有几件藏品已经在用 ----------
  const [versions, uses] = await Promise.all([
    db
      .select({ workId: editions.workId, attributes: editions.attributes })
      .from(editions)
      .where(and(inArray(editions.workId, ordered), editionVisibleToSpace(spaceId)))
      .orderBy(asc(editions.createdAt), asc(editions.id)),
    db
      .select({ workId: editions.workId, total: count() })
      .from(items)
      .innerJoin(editions, eq(editions.id, items.editionId))
      .where(and(inArray(editions.workId, ordered), eq(items.spaceId, spaceId)))
      .groupBy(editions.workId),
  ]);
  const versionsOf = new Map<string, Attributes[]>();
  for (const row of versions) {
    versionsOf.set(row.workId, [...(versionsOf.get(row.workId) ?? []), row.attributes]);
  }
  const using = new Map(uses.map((row) => [row.workId, Number(row.total)]));

  return ordered.map((id) => {
    const twin = found.get(id)!;
    return {
      workId: twin.id,
      title: twin.title,
      chineseName: twin.chineseName,
      aliases: twin.aliases ?? [],
      source: sourceOf(twin.ownerSpaceId),
      byIsbn: withIsbn.has(id),
      summary: describe(template, twin, versionsOf.get(id) ?? [], using.get(id) ?? 0),
      itemCount: using.get(id) ?? 0,
    };
  });
}

/**
 * 自己录的版本上写了 ISBN 的，有 ISBN 一样的版本的另一样东西。只认书的模板（只有它有 ISBN）。
 * 目录里的 ISBN 记在外部编号上，有索引；这个空间自己录的只写在版本的资料里，自己录的东西不多，取出来在内存里比。
 * 条码比的时候去掉分隔符、不分大小写（见 codeOf）：外部编号里记的和这里填的写法可以不一样，所以取回来再认一遍。
 */
async function twinsByIsbn(spaceId: string, own: TwinWork): Promise<TwinWork[]> {
  const mine = await db
    .select({ attributes: editions.attributes })
    .from(editions)
    .where(eq(editions.workId, own.id));
  const typed = mine
    .map((row) => row.attributes.isbn)
    .filter((value): value is string => typeof value === "string" && value !== "");
  const codes = new Set(typed.map(codeOf).filter(Boolean));
  if (codes.size === 0) return [];
  // 外部编号里记的可能带着分隔符：原样和去掉分隔符的写法都找
  const spellings = [...new Set(typed.flatMap((value) => [value, codeOf(value)]))];

  // 目录里的：按外部编号找回来，再按去掉分隔符的认一遍
  const catalog = await db
    .select({ workId: editions.workId, isbn: externalIds.externalId })
    .from(externalIds)
    .innerJoin(editions, eq(editions.id, externalIds.editionId))
    .where(
      and(
        eq(externalIds.source, ISBN_SOURCE),
        inArray(externalIds.externalId, spellings),
        isNull(editions.ownerSpaceId),
        ne(editions.workId, own.id),
      ),
    );
  const ids = new Set(catalog.filter((row) => codes.has(codeOf(row.isbn))).map((row) => row.workId));

  // 这个空间自己录的：同一个模板的取出来，比它们版本上的 ISBN
  const others = await db
    .select(twinColumns)
    .from(works)
    .where(
      and(
        eq(works.ownerSpaceId, spaceId),
        eq(works.templateId, own.templateId),
        ne(works.id, own.id),
      ),
    );
  if (others.length > 0) {
    const theirs = await db
      .select({ workId: editions.workId, attributes: editions.attributes })
      .from(editions)
      .where(inArray(editions.workId, others.map((other) => other.id)));
    for (const row of theirs) {
      if (codes.has(codeOf(row.attributes.isbn))) ids.add(row.workId);
    }
  }
  if (ids.size === 0) return [];

  const rows = await db.select(twinColumns).from(works).where(inArray(works.id, [...ids]));
  // 只认同一个模板的
  return rows.filter((row) => row.templateId === own.templateId);
}

/** 提示里说一句它是谁：基本信息的文字字段（作者、艺术家、开发商）、头几个版本的说明，和已经有几件藏品在用。 */
function describe(
  template: TemplateDef,
  work: TwinWork,
  editions: Attributes[],
  itemCount: number,
): string {
  const basics = template.work
    .filter((field) => field.kind === "text")
    .map((field) => attrLabel(template, "work", work.attributes, field.key));
  const versions = editions
    .map((edition) => editionSummary(template, edition))
    .filter(Boolean);
  return [
    ...basics,
    versions.length > 3
      ? `${versions.slice(0, 3).join("；")} 等 ${versions.length} 个版本`
      : versions.join("；"),
    itemCount > 0 ? `已经有 ${itemCount} 件藏品` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
