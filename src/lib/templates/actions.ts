"use server";

// 模板的服务器操作：新建或者修改、删除。录入表单里管理模板的那一块调用。只能在服务器端使用。
import { inSpace, refreshAll, EXPIRED } from "../spaces/guard.ts";
import { deleteTemplate, saveTemplate, type TemplateResult } from "./mutations.ts";

const expired = (): TemplateResult => ({ ok: false, error: EXPIRED });

/**
 * 新建一个模板，或者改一个已有的：名字、自己加的字段、常用标签一次存好。
 * input 不带编号是新建。里面的规则见 saveTemplate。
 */
export async function saveTemplateAction(input: unknown): Promise<TemplateResult> {
  return inSpace(async (spaceId) => {
    const result = await saveTemplate(spaceId, input);
    if (result.ok) refreshAll();
    return result;
  }, expired());
}

export async function deleteTemplateAction(templateId: string): Promise<TemplateResult> {
  return inSpace(async (spaceId) => {
    const result = await deleteTemplate(spaceId, templateId);
    if (result.ok) refreshAll();
    return result;
  }, expired());
}
