import "server-only";
// 每个人自己的空间的建立：第一次用到时把它建出来，并把这个人记成它的 owner。找空间的入口在 guard.ts。只能在服务器端使用。
import { and, asc, eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { spaceMembers, spaces } from "../../db/base.ts";

// 成员关系里的角色，见 base.ts 的 space_members
const OWNER = "owner";

/**
 * 这个人自己的空间的编号。还没有时顺便建出来，所以它算改动，不放在查询那一边。
 * 一个人第一次进来时页面和接口可能同时到：短名里带着用户编号又不能重复，所以同时来几次也只建得出这一个。
 */
export async function ensureOwnSpaceId(userId: string): Promise<string> {
  const [mine] = await db
    .select({ spaceId: spaceMembers.spaceId })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.userId, userId), eq(spaceMembers.role, OWNER)))
    .orderBy(asc(spaceMembers.createdAt))
    .limit(1);
  if (mine) return mine.spaceId;

  const slug = `u-${userId}`;
  await db.insert(spaces).values({ slug, name: "我的藏品" }).onConflictDoNothing();

  const [space] = await db
    .select({ id: spaces.id })
    .from(spaces)
    .where(eq(spaces.slug, slug))
    .limit(1);
  if (!space) throw new Error("空间创建失败");

  await db
    .insert(spaceMembers)
    .values({ spaceId: space.id, userId, role: OWNER })
    .onConflictDoNothing();
  return space.id;
}
