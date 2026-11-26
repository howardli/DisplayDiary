"use server";

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { deleteItem } from "@/lib/items/queries";
import { itemPayloadSchema } from "@/lib/items/payload";
import { saveItem } from "@/lib/items/save";
import { getDefaultSpaceId } from "@/lib/spaces";

export interface SaveState {
  error?: string;
  // 键是“层.字段名”，比如 edition.platform
  fieldErrors?: Record<string, string>;
}

// 表单把全部内容放在一个叫 payload 的字段里，内容是 JSON。
export async function saveItemAction(
  _previous: SaveState,
  formData: FormData,
): Promise<SaveState> {
  if (!(await getSession())) {
    return { error: "登录状态已过期，请重新登录后再保存" };
  }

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

  const result = await saveItem(await getDefaultSpaceId(), parsed.data);
  if (!result.ok) return result;

  redirect(`/items/${result.id}`);
}

export async function deleteItemAction(formData: FormData): Promise<void> {
  if (!(await getSession())) {
    redirect("/login");
  }

  const id = String(formData.get("id") ?? "");
  if (id) await deleteItem(await getDefaultSpaceId(), id);

  redirect("/");
}
