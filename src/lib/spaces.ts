import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { spaces } from "@/db/schema";

// personal 固定留给默认空间。
const DEFAULT_SLUG = "personal";

/** 第一版只有一个默认空间。第一次调用时顺便把它建出来。 */
export async function getDefaultSpaceId(): Promise<string> {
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
