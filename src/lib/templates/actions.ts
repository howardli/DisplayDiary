"use server";

// 模板的服务器操作：改一个类别的字段。录入表单里管理类别的那一块调用。只能在服务器端使用。
// 模板跟着类别一起建、一起改名和删除，没有单独的新建、删除（一个类别一个模板，见 ../categories/actions.ts）。
import { changeInSpace } from "../spaces/guard.ts";
import { saveTemplate, type TemplateResult } from "./mutations.ts";

/**
 * 改一个类别的字段：各层自己加的字段、常用标签、“区分实体和数字”一次存好。
 * input 带着模板的编号。里面的规矩见 saveTemplate。
 */
export async function saveTemplateAction(input: unknown): Promise<TemplateResult> {
  return changeInSpace((spaceId) => saveTemplate(spaceId, input));
}
