import "server-only";
// 服务器操作、接口、页面读数据之前都要做的两件事：认登录状态，找到默认空间。只能在服务器端使用。
import { revalidatePath } from "next/cache";
import { connection } from "next/server";
import { getSession, requireSession } from "../auth/session.ts";
import { ensureDefaultSpaceId } from "./mutations.ts";

/** 登录状态过期时回给界面的那句话。 */
export const EXPIRED = "登录状态已过期，请重新登录";

/**
 * 页面读数据之前先调它，要放在 Suspense 边界里面：等真正的请求进来（预渲染阶段不读登录状态，也不查数据库），
 * 认登录（没登录时 requireSession 会把人送去登录页），再找到默认空间。
 */
export async function requestSpace(): Promise<string> {
  await connection();
  await requireSession();
  return ensureDefaultSpaceId();
}

/**
 * 在默认空间里做一件事。没登录时什么都不做，按 expired 回话（各处的操作回的类型不一样，自己给）。
 * run 只会在登录之后被调用，拿到的 spaceId 一定是这个人的默认空间，所以里面的查询不用再认登录状态。
 */
export async function inSpace<T>(run: (spaceId: string) => Promise<T>, expired: T): Promise<T> {
  if (!(await getSession())) return expired;
  return run(await ensureDefaultSpaceId());
}

/**
 * 把整个站点刷新一遍。盒子、类别、模板会出现在录入表单、筛选栏、卡片、首页和盒子的页面上，
 * 改了它们就整体刷新，不用挨个记哪些页面要刷。
 */
export const refreshAll = () => revalidatePath("/", "layout");

/**
 * 改东西的服务器操作多用它：在默认空间里做一件事，做成了（result.ok）就整体刷新一遍（见 refreshAll）。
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
