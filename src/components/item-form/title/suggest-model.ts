// 联想列表该出哪几块（见 suggest-list.tsx）：不依赖界面的那点判断，单独配单元测试。
import { isBuiltInTemplate } from "@/lib/templates/built-in";
import type { TemplateDef } from "@/lib/templates/definition";

/** 输入的是一个豆瓣的地址时，列表换成“从豆瓣收录”，不去找作品。认得出条目、认不出各算一种 */
export type LinkState = "ok" | "unsupported" | null;

/**
 * 等结果超过这么久（毫秒）才出一行“正在找…”。停下来 250 毫秒才去查（见 use-work-lookup.ts），
 * 再加上查的那一下；平时结果早就到了，不用每次一打字就先闪一下转圈
 */
export const WAIT_LONG = 400;

export interface SuggestInput {
  link: LinkState;
  // 等新结果中
  loading: boolean;
  // 列得出的作品有几行。等新结果时留着的是上一次的，也算
  rows: number;
  // 只在这个类别录过的东西里找。不给是在跨着所有类别找（添加页上的搜索）
  template: TemplateDef | undefined;
  // 版本层有要填的东西时才有“新建”这一行
  hasEditions: boolean;
  // 这一回输入以来查完过没有。清空了再打字，重新算
  answered: boolean;
}

export interface SuggestParts {
  link: LinkState;
  loading: boolean;
  rows: number;
  // 贴在最底下的那一栏：去豆瓣找、新建
  footer: boolean;
  // 除了“正在找…”以外有没有别的行。一块都没有时列表不弹，别挂一个空盒子
  shown: boolean;
}

export function suggestPartsOf({ link, loading, rows, template, hasEditions, answered }: SuggestInput): SuggestParts {
  if (link) return { link, loading: false, rows: 0, footer: false, shown: true };
  if (!hasEditions) return { link: null, loading, rows, footer: false, shown: rows > 0 };

  // 书、唱片、游戏一开头只出标题，点了“新建”字段才出来；跨着类别找的也是，选中了才进表单。所以它们有“新建”那一行，
  // 查完一次以后就一直在，等新结果时也留着。
  // 第一次还没查完时先不出：查到了对得上的作品，它们排在上面，这一行就得往下挪，正要点它的人会点空，
  // 或者点到挪过来的那一行（去豆瓣找、加一个自己的版本）。等有准话了连着结果一起出来，出来就不挪了。
  // 查最多等一小会儿（见 use-work-lookup.ts 的 LOOKUP_LIMIT），服务器不答也算查完
  if (!template || isBuiltInTemplate(template.id)) {
    const footer = answered;
    return { link: null, loading, rows, footer, shown: rows > 0 || footer };
  }

  // 自己建的类别字段已经在下面了，不用点：录过的里有对得上的才列出来，顺带才出“新建”。一条都对不上就不弹，
  // 免得弹一行“新建《X》 还没有录过”，正好盖住下面那个字段的标签
  return { link: null, loading, rows, footer: rows > 0, shown: rows > 0 };
}
