"use server";

import { revalidatePath } from "next/cache";
import {
  deleteTemplate,
  saveTemplate,
  type TemplateResult,
} from "@/lib/templates/queries";
import { getSession } from "@/lib/auth";
import { getDefaultSpaceId } from "@/lib/spaces";

// 模板的字段会出现在录入表单、筛选栏和卡片上，所以把整个站点刷新一遍。
const refreshAll = () => revalidatePath("/", "layout");

const expired = (): TemplateResult => ({ ok: false, error: "登录状态已过期，请重新登录" });

/**
 * 新建一个模板，或者改一个已有的：名字、自己加的字段、常用标签一次存好。
 * input 不带编号是新建。里面的规则见 saveTemplate。
 */
export async function saveTemplateAction(input: unknown): Promise<TemplateResult> {
  if (!(await getSession())) return expired();

  const result = await saveTemplate(await getDefaultSpaceId(), input);
  if (result.ok) refreshAll();
  return result;
}

export async function deleteTemplateAction(templateId: string): Promise<TemplateResult> {
  if (!(await getSession())) return expired();

  const result = await deleteTemplate(await getDefaultSpaceId(), templateId);
  if (result.ok) refreshAll();
  return result;
}
