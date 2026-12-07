import "server-only";
// 这样东西以前录过没有：手填保存时服务器先按规矩找一遍已有的作品和一模一样的版本。只能在服务器端使用。
// 比法本身（是不是同一样东西、两份版本资料是不是一样）在不连数据库的 src/lib/works/same-thing.ts 里。
import { and, asc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { editions, works } from "../../../db/schema.ts";
import type { Attributes } from "../../templates/validation.ts";
import { workNames } from "../../works/names.ts";
import { chunkSpellings, sameAttributes, sameThing, titleChunks, type ThingLike } from "../../works/same-thing.ts";
import { aliasText, visibleToSpace } from "./sql.ts";
import { escapeLike } from "../../core/text.ts";
import { isFormat } from "../../templates/values.ts";
import type { Format, TemplateDef } from "../../templates/definition.ts";

/** 一样东西名下那个资料一模一样的版本。 */
export interface SameEditionFound {
  editionId: string;
  // 归不归这个空间：目录里的版本不归，只能引用
  owned: boolean;
  format: Format | null;
}

/** 已经录过的同一样东西（见 findSameThing），连同它名下那个资料一模一样的版本。 */
export interface SameThingFound {
  workId: string;
  title: string;
  attributes: Record<string, unknown>;
  // 归不归这个空间：公共目录里的不归，只能引用
  owned: boolean;
  // 它名下这个空间能选的版本里，资料和填的一模一样的那个。没有时是 null
  editionId: string | null;
  editionOwned: boolean;
  editionFormat: Format | null;
}

/**
 * 一样东西名下、这个空间能选的版本里，资料和给出的一模一样的那个。没有时是 null。
 * 已经录重了的取先录的那个。在它下面自己填版本时用它：填的和他人的某一版一模一样，就用那一版，不再建一个重复的。
 */
export async function findSameEdition(
  spaceId: string,
  workId: string,
  edition: Attributes,
): Promise<SameEditionFound | null> {
  const versions = await db
    .select({
      id: editions.id,
      attributes: editions.attributes,
      ownerId: editions.ownerSpaceId,
    })
    .from(editions)
    .where(
      and(
        eq(editions.workId, workId),
        or(eq(editions.ownerSpaceId, spaceId), isNull(editions.ownerSpaceId)),
      ),
    )
    .orderBy(asc(editions.createdAt), asc(editions.id));
  const same = versions.find((version) => sameAttributes(version.attributes, edition));
  if (!same) return null;
  return {
    editionId: same.id,
    owned: same.ownerId === spaceId,
    format: isFormat(same.attributes.format) ? same.attributes.format : null,
  };
}

/**
 * 这样东西录过没有：公共目录里的和自己空间里的都算，只在按同一个模板记的作品里找，规矩见 src/lib/works/same-thing.ts。
 * 找到了，再看看它名下有没有哪个版本的资料和填的一模一样：有就该直接用那个版本，不再建一个重复的。
 * 先按标题粗筛（走标题上的索引），再按规矩比；填的名字对得上某个作品中文名、别名的也先找出来
 * （手填的是中文的游戏名，目录里的作品记的是英文原名），中文名和别名上没有索引，这一条是整张表扫。
 * 已经录重了的取公共目录里的那个，其次先录的那个。
 */
export async function findSameThing(
  spaceId: string,
  template: TemplateDef,
  thing: ThingLike,
  edition: Attributes,
): Promise<SameThingFound | null> {
  const chunks = titleChunks(thing.title);
  const rows = await db
    .select({
      id: works.id,
      title: works.title,
      attributes: works.attributes,
      ownerId: works.ownerSpaceId,
      chineseName: works.chineseName,
      aliases: works.aliases,
    })
    .from(works)
    .where(
      and(
        eq(works.templateId, template.id),
        visibleToSpace(spaceId),
        or(
          chunks.length > 0
            ? and(
                ...chunks.map((chunk) =>
                  or(
                    ...chunkSpellings(chunk).map((spelling) =>
                      ilike(works.title, `%${escapeLike(spelling)}%`),
                    ),
                  ),
                ),
              )
            : // 标题太短、拆不出能模糊找的一段（“UP”“P.T.”）：只能按整个标题找，不分大小写
              ilike(works.title, escapeLike(thing.title)),
          ilike(aliasText(), `%${escapeLike(thing.title)}%`),
        ),
      ),
    )
    .orderBy(sql`${works.ownerSpaceId} is null desc`, asc(works.createdAt), asc(works.id));
  const work = rows.find((row) =>
    sameThing(template, thing, {
      title: row.title,
      attributes: row.attributes ?? {},
      names: workNames({ chineseName: row.chineseName, aliases: row.aliases ?? [] }),
    }),
  );
  if (!work) return null;

  const same = await findSameEdition(spaceId, work.id, edition);
  return {
    workId: work.id,
    title: work.title,
    attributes: work.attributes,
    owned: work.ownerId === spaceId,
    editionId: same?.editionId ?? null,
    editionOwned: same?.owned ?? false,
    editionFormat: same?.format ?? null,
  };
}
