// 在公共目录里按外部编号找东西：这个编号指向哪个版本、哪个作品，一个版本现在的封面。
// 还有比两份资料是不是一模一样的 sameData：导入时靠它做“没变就不动”。
// 数据库连接由调用方传入，脚本和服务器接口都能用。只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。
import { and, eq } from "drizzle-orm";
import { editions, externalIds, media } from "../../../db/schema.ts";
import type { Database } from "../../../db/types.ts";

/** 这个外部编号指向的版本。 */
export async function findEdition(
  db: Database,
  source: string,
  externalId: string,
): Promise<{ workId: string; editionId: string } | null> {
  const [row] = await db
    .select({ workId: editions.workId, editionId: editions.id })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .where(and(eq(externalIds.source, source), eq(externalIds.externalId, externalId)))
    .limit(1);
  return row ?? null;
}

/** 这个外部编号指向的作品。 */
export async function findWork(
  db: Database,
  source: string,
  externalId: string,
): Promise<{ workId: string } | null> {
  const [row] = await db
    .select({ workId: externalIds.workId })
    .from(externalIds)
    .where(and(eq(externalIds.source, source), eq(externalIds.externalId, externalId)))
    .limit(1);
  return row?.workId ? { workId: row.workId } : null;
}

/** 一个版本现在的封面连同它的来源地址，没有时是 null。 */
export async function findCover(
  db: Database,
  editionId: string,
): Promise<{ id: string; sourceUrl: string | null } | null> {
  const [row] = await db
    .select({ id: media.id, sourceUrl: media.sourceUrl })
    .from(media)
    .where(eq(media.editionId, editionId))
    .limit(1);
  return row ?? null;
}

/** 一个版本现在的封面，没有时是 null。 */
export async function findCoverId(db: Database, editionId: string): Promise<string | null> {
  return (await findCover(db, editionId))?.id ?? null;
}

// 对象里值不是 undefined 的键。undefined 存不进数据库，比的时候也不算
const storedKeys = (value: Record<string, unknown>) =>
  Object.keys(value).filter((key) => value[key] !== undefined);

/**
 * 两份资料是不是一模一样。对象不看键的先后（数据库存过一遍后顺序会变），数组要看。
 * 值是 undefined 的键当作没有：它们存不进数据库，要比的是存进去的样子。
 */
export function sameData(mine: unknown, theirs: unknown): boolean {
  if (mine === theirs) return true;
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    return mine.length === theirs.length && mine.every((item, index) => sameData(item, theirs[index]));
  }
  if (mine && theirs && typeof mine === "object" && typeof theirs === "object") {
    const left = mine as Record<string, unknown>;
    const right = theirs as Record<string, unknown>;
    const keys = storedKeys(left);
    return (
      keys.length === storedKeys(right).length &&
      keys.every((key) => Object.hasOwn(right, key) && sameData(left[key], right[key]))
    );
  }
  return false;
}
