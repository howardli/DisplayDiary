// 模板在服务器和浏览器之间传递的样子，以及由它算出这个模板实际用的字段。
// 都是不查数据库的纯函数：服务器把它从数据库里读出来交给页面，页面再交给浏览器组件。

import { composeTemplate, type OwnField } from "./fields.ts";
import { builtInTemplate } from "./built-in.ts";
import type { TemplateDef } from "./definition.ts";

/**
 * 交给浏览器组件的模板信息，都是可以直接序列化的普通值。
 * 预制的三个（见 built-in.ts）和自己建的是同一个样子：这个空间加上去的部分都在数据库里，
 * 预制的那部分定义不在，合成时按编号去 built-in.ts 拿（见 templateOf）。
 */
export interface TemplateInfo {
  id: string;
  name: string;
  /** 区分实体和数字两种形态 */
  hasFormat: boolean;
  /** 这个空间在它上面自己加的字段。自己建的模板，全部字段都在这里 */
  fields: OwnField[];
  /** 这个空间在它上面自己加的常用标签 */
  suggestedTags: string[];
  /** 这个空间给它挑的封面栏位的宽高比。null 是没挑过；预制的类别定死了，不看它 */
  slot: number | null;
}

const composed = new WeakMap<TemplateInfo, TemplateDef>();

/**
 * 这个模板实际用的字段：预制的定义（有的话）加上这个空间自己加的，合成一份。
 * 是不是预制的只在这儿认一次，别处只看合成出来的 TemplateDef。
 */
export function templateOf(template: TemplateInfo | undefined | null): TemplateDef | undefined {
  if (!template) return undefined;
  let def = composed.get(template);
  if (!def) {
    def = composeTemplate({
      id: template.id,
      label: template.name,
      base: builtInTemplate(template.id),
      hasFormat: template.hasFormat,
      fields: template.fields,
      suggestedTags: template.suggestedTags,
      slot: template.slot,
    });
    composed.set(template, def);
  }
  return def;
}

/**
 * 把一个模板放进清单：已经在里面的换成它，不在的加进去，先后照 sortTemplates。
 * 新建类别、改了字段、类别改名之后，浏览器里留的那份清单跟着变，用的都是它。
 */
export function withTemplate<T extends TemplateInfo>(list: readonly T[], template: T): T[] {
  return sortTemplates(
    list.some((item) => item.id === template.id)
      ? list.map((item) => (item.id === template.id ? template : item))
      : [...list, template],
  );
}

/** 按名字排好。先后只是让清单有个定数，界面上类别的先后另有一份（见 src/lib/categories/model.ts 的 sortCategories）。 */
export function sortTemplates<T extends { name: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
}

/**
 * 一组模板，按编号找。服务器每次请求读一次，浏览器组件从属性里拿到一份。
 */
export class TemplateSet {
  // 字段明写出来，不用 constructor(readonly list) 那种简写：node 直接加载这个文件时只剥掉类型，不转换那种写法
  readonly list: readonly TemplateInfo[];
  private readonly byId: ReadonlyMap<string, TemplateInfo>;

  constructor(list: readonly TemplateInfo[]) {
    this.list = list;
    this.byId = new Map(list.map((template) => [template.id, template]));
  }

  get(id: string | null | undefined): TemplateInfo | undefined {
    return id ? this.byId.get(id) : undefined;
  }

  /** 这个编号的模板实际用的字段。没有这个模板时是 undefined。 */
  def(id: string | null | undefined): TemplateDef | undefined {
    return templateOf(this.get(id));
  }

  /** 一个类别用的模板。自由添加没有模板，所以是 undefined。 */
  forCategory(category: { templateId: string | null } | undefined | null): TemplateInfo | undefined {
    return category ? this.get(category.templateId) : undefined;
  }
}
