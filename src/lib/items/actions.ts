"use server";

// 藏品的服务器操作：保存、删除。录入表单和详情页上的按钮调用。只能在服务器端使用。
import { redirect } from "next/navigation";
import { withSaved } from "../add/flow.ts";
import { safeNextPath } from "../auth/safe-redirect.ts";
import { inSpace } from "../spaces/guard.ts";
import { itemPayloadSchema } from "./payload.ts";
import { saveItem } from "./save/index.ts";
import { deleteItem } from "./mutations.ts";

export interface SaveState {
  error?: string;
  // 键是“层.字段名”，比如 edition.platform
  fieldErrors?: Record<string, string>;
}

// 表单把全部内容放在一个叫 payload 的字段里，内容是 JSON。
// 点的是“保存并再来一个”时，还带着 then=again 和回来用的地址 continue。
export async function saveItemAction(
  _previous: SaveState,
  formData: FormData,
): Promise<SaveState> {
  return inSpace(async (spaceId) => {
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

    // “保存并再来一个”：回到来时的入口，把刚存好的那一件带上，那边浮一条提示
    const again = formData.get("then") === "again";
    const continueTo = formData.get("continue");
    if (
      again &&
      typeof continueTo === "string" &&
      continueTo.startsWith("/") &&
      !continueTo.startsWith("//")
    ) {
      redirect(withSaved(continueTo, result.id, parsed.data.title, result.note));
    }

    // 保存时系统替人认了亲的，到详情页上说一声
    redirect(result.note ? `/items/${result.id}?note=${result.note}` : `/items/${result.id}`);
  }, { error: "登录状态已过期，请重新登录后再保存" });
}

/**
 * 删除藏品。表单里带了 back（站内的一个地址）就回到那儿，比如这件藏品所在的盒子；
 * 没带就回首页。地址只认站内的，带了别的网站的地址也回首页。
 */
export async function deleteItemAction(formData: FormData): Promise<void> {
  return inSpace(async (spaceId) => {
    const id = String(formData.get("id") ?? "");
    if (id) await deleteItem(spaceId, id);

    const back = formData.get("back");
    redirect(back ? safeNextPath(back) : "/");
  }, undefined);
}
