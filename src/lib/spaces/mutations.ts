import "server-only";
// 默认空间的建立：第一次用到时把它建出来。第一版只有一个默认空间。读取登录状态、找默认空间的入口在 guard.ts。
import { eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { spaces } from "../../db/schema.ts";

// personal 固定留给默认空间。
const DEFAULT_SLUG = "personal";

/** 默认空间的编号。还没有时顺便建出来，所以它算改动，不放在查询那一边。 */
export async function ensureDefaultSpaceId(): Promise<string> {
  await db
    .insert(spaces)
    .values({ slug: DEFAULT_SLUG, name: "我的藏品" })
    .onConflictDoNothing();

  const [space] = await db
    .select({ id: spaces.id })
    .from(spaces)
    .where(eq(spaces.slug, DEFAULT_SLUG))
    .limit(1);
  if (!space) throw new Error("默认空间创建失败");

  return space.id;
}
