import "server-only";
// 一样东西名下那个资料一模一样的版本：在已有的作品下自己填版本时，保存先按它找一遍，有一模一样的就用那个，不再建一个重复的。
// 只能在服务器端使用。比法本身（两份版本资料是不是一样）在不连数据库的 src/lib/works/same-thing.ts 里。
// 这样东西本身是不是和已有的是同一样东西，保存时不认：由人在藏品的详情页上确认（见 src/lib/items/queries/merge.ts）。
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { editions } from "../../../db/schema.ts";
import type { Attributes } from "../../templates/validation.ts";
import { sameAttributes } from "../../works/same-thing.ts";
import { isFormat } from "../../templates/values.ts";
import type { Format } from "../../templates/definition.ts";

/** 一样东西名下那个资料一模一样的版本。 */
export interface SameEditionFound {
  editionId: string;
  // 归不归这个空间：目录里的版本不归，只能引用
  owned: boolean;
  format: Format | null;
}

/**
 * 一样东西名下、这个空间能选的版本里，资料和给出的一模一样的那个。没有时是 null。
 * 已经录重了的取先录的那个。在它下面自己填版本时用它：填的和已有的某一版一模一样，就用那一版，不再建一个重复的。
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
