import "server-only";
// 服务器操作、接口、页面读数据之前都要做的两件事：认登录状态，找到这个人的空间。只能在服务器端使用。
import { revalidatePath } from "next/cache";
import { connection } from "next/server";
import { getSession, requireSession } from "../auth/session.ts";
import { ensureOwnSpaceId } from "./mutations.ts";

/**
 * 页面读数据之前先调它，要放在 Suspense 边界里面：等真正的请求进来（预渲染阶段不读登录状态，也不查数据库），
 * 认登录（没登录时 requireSession 会把人送去登录页），再找到这个人的空间。
 */
export async function requestSpace(): Promise<string> {
  await connection();
  const session = await requireSession();
  return ensureOwnSpaceId(session.userId);
}

/**
 * 接口里用：认登录，找到这个人的空间。没登录时返回 null，由接口自己决定怎么拒绝（多是回 401）。
 * 页面不用它，页面用 requestSpace。
 */
export async function currentSpace(): Promise<{ userId: string; spaceId: string } | null> {
  const session = await getSession();
  if (!session) return null;
  return { userId: session.userId, spaceId: await ensureOwnSpaceId(session.userId) };
}

/**
 * 在这个人的空间里做一件事。没登录时什么都不做，按 expired 回话（各处的操作回的类型不一样，自己给）。
 * run 只会在登录之后被调用，拿到的 spaceId 一定是这个人的空间，所以里面的查询不用再认登录状态。
 * 只关乎账号自己的操作（改密码这些）不走这儿，用 auth/session.ts 的 asUser。
 */
export async function inSpace<T>(run: (spaceId: string) => Promise<T>, expired: T): Promise<T> {
  const session = await getSession();
  if (!session) return expired;
  return run(await ensureOwnSpaceId(session.userId));
}

/**
 * 把整个站点刷新一遍。盒子、类别、模板会出现在录入表单、筛选栏、卡片、首页和盒子的页面上，
 * 改了它们就整体刷新，不用挨个记哪些页面要刷。
 */
export const refreshAll = () => revalidatePath("/", "layout");

/**
 * 改东西的服务器操作多用它：在这个人的空间里做一件事，做成了（result.ok）就整体刷新一遍（见 refreshAll）。
 * 没登录时和 inSpace 一样什么都不做，按 expired 回话。
 */
export async function changeInSpace<T extends { ok: boolean }>(
  run: (spaceId: string) => Promise<T>,
  expired: T,
): Promise<T> {
  return inSpace(async (spaceId) => {
    const result = await run(spaceId);
    if (result.ok) refreshAll();
    return result;
  }, expired);
}
