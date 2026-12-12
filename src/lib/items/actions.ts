"use server";

// 藏品的服务器操作：保存、删除、把自己录的东西并到已有的下面。录入表单和详情页上的按钮调用。只能在服务器端使用。
import { redirect } from "next/navigation";
import { withSaved } from "../add/flow.ts";
import { isUuid } from "../core/text.ts";
import { isSitePath, safeNextPath } from "../core/url.ts";
import { formInSpace } from "../spaces/guard.ts";
import { itemPayloadSchema } from "./payload.ts";
import { saveItem } from "./save/index.ts";
import { deleteItem, mergeOwnThing } from "./mutations.ts";

export interface SaveState {
  error?: string;
  // 登录状态过期了，表单底部顺便给出“去重新登录”的入口
  expired?: true;
  // 键是“层.字段名”，比如 edition.platform
  fieldErrors?: Record<string, string>;
}

// 表单把全部内容放在一个叫 payload 的字段里，内容是 JSON。
// 点的是“保存并再来一个”时，还带着 then=again 和回来用的地址 continue。
export async function saveItemAction(
  _previous: SaveState,
  formData: FormData,
): Promise<SaveState> {
  return formInSpace(async (spaceId) => {
    let payload: unknown;
    try {
      payload = JSON.parse(String(formData.get("payload")));
    } catch {
      return { error: "提交的内容读不出来，请刷新页面重试" };
    }

    const parsed = itemPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return { error: `提交的内容不对：${parsed.error.issues[0]?.message ?? "格式错误"}` };
    }

    const result = await saveItem(spaceId, parsed.data);
    if (!result.ok) return result;

    // “保存并再来一个”：回到来时的入口，把刚存好的那一件带上，那边浮一条提示。来时的入口只能是站内的地址
    const again = formData.get("then") === "again";
    const continueTo = formData.get("continue");
    if (again && isSitePath(continueTo)) {
      redirect(withSaved(continueTo, result.id, parsed.data.title, result.note));
    }

    // 保存时系统替人做了什么（用的是已有的版本），到详情页上说一声
    redirect(result.note ? `/items/${result.id}?note=${result.note}` : `/items/${result.id}`);
  }, "后再保存");
}

export interface DeleteState {
  error?: string;
  expired?: true;
}

/**
 * 删除藏品。表单里带了 back（站内的一个地址）就回到那儿，比如这件藏品所在的盒子；
 * 没带就回首页。地址只认站内的，带了别的网站的地址也回首页。
 * 登录过期时交回错误和 expired 标记，让确认弹窗留在原地提示，不静默关窗。
 */
export async function deleteItemAction(
  _previous: DeleteState,
  formData: FormData,
): Promise<DeleteState> {
  return formInSpace(async (spaceId) => {
    const id = String(formData.get("id") ?? "");
    if (!isUuid(id)) return { error: "这件藏品不存在了，请刷新页面" };
    await deleteItem(spaceId, id);

    const back = formData.get("back");
    redirect(back ? safeNextPath(back) : "/");
  }, "后再删除");
}

export interface MergeState {
  // 并过去了：说一声并到了哪一样下面
  merged?: string;
  error?: string;
  expired?: true;
}

/**
 * 把自己录的一样东西并到已经有的那样东西下：详情页上的提示里点了“并过去”（见 mutations.ts 的 mergeOwnThing）。
 * 并到哪一样只能从找出来的那几样里挑，服务器上再认一遍，不认表单报上来的。
 */
export async function mergeThingAction(
  _previous: MergeState,
  formData: FormData,
): Promise<MergeState> {
  return formInSpace(async (spaceId) => {
    const own = String(formData.get("own") ?? "");
    const target = String(formData.get("target") ?? "");
    if (!isUuid(own) || !isUuid(target)) {
      return { error: "这件东西的编号不对，请刷新页面重试" };
    }
    const result = await mergeOwnThing(spaceId, own, target);
    return result.ok ? { merged: `并过去了：现在挂在《${result.title}》下面。` } : { error: result.error };
  }, "后再试");
}
