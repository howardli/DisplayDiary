// 类别和字段模板之间的关系。服务器页面、浏览器组件共用，都是不查数据库的纯函数。
//
// 类别是录入时选的分类，存在 categories 表里；字段模板决定要填哪些字段，写在 registry.ts 里。
// 标品（书籍、唱片、游戏）是类别，自己新建的类别也挑一个标品的字段模板。
// 其余的东西没有类别，自由添加，记在 other 这一个下面。
import { CATEGORY_IDS, getTemplate, type CategoryDef, type CategoryId } from "./registry.ts";

/** 自由添加的藏品记在这个类别下。它是内置的，不能改名、删除或藏起来。 */
export const FREE_CATEGORY_ID = "other";

/** 交给浏览器组件的类别信息，都是可以直接序列化的普通值。 */
export interface CategoryInfo {
  id: string;
  name: string;
  template: CategoryId;
  hidden: boolean;
}

/** 内置的类别。编号和字段模板的名字相同，由数据库迁移带进表里（0004_built_in_categories.sql）。 */
export const BUILT_IN_CATEGORY_IDS: readonly string[] = CATEGORY_IDS;

/** 是不是内置的类别。内置的不能改名、删除，只能藏起来或者挪位置。 */
export const isBuiltInCategory = (id: string): boolean => BUILT_IN_CATEGORY_IDS.includes(id);

/** 这个类别用的字段模板。认不出来时返回 undefined。 */
export function templateOf(category: { template: string } | undefined | null): CategoryDef | undefined {
  return category ? getTemplate(category.template) : undefined;
}

/** 这是不是标品的类别，也就是有作品和版本两层、能搜目录的。 */
export const isStandardCategory = (category: { template: string } | undefined | null): boolean =>
  templateOf(category)?.hasEdition === true;

/** 按先后的顺序排好：自由添加永远排在最后。 */
export function sortCategories<T extends { id: string; sortOrder: number; name: string }>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(a.id === FREE_CATEGORY_ID) - Number(b.id === FREE_CATEGORY_ID) ||
      a.sortOrder - b.sortOrder ||
      a.name.localeCompare(b.name, "zh-Hans-CN"),
  );
}

/**
 * 编辑时能不能把一件藏品从 from 这个类别换到 to 这个类别。
 * 能换时返回 null，不能时返回一句说明。
 *
 * 自由添加的可以随意改成标品。标品之间只有字段模板相同的才能互换（比如“书籍”和“画册”），
 * 换成别的会丢掉已经记好的作品和版本。
 */
export function categoryChangeError(
  from: CategoryInfo | undefined,
  to: CategoryInfo,
  hasWork: boolean,
): string | null {
  if (from && from.id === to.id) return null;
  // 自由添加的没有作品和版本，换成什么都行
  if (!hasWork) return null;
  // 记着作品和版本，却认不出原来是什么标品的，不知道换掉会不会丢东西，按会丢处理
  if (!from || templateOf(from)?.hasEdition !== true) {
    return `这件藏品记着作品和版本，不能换成“${to.name}”`;
  }
  if (from.template === to.template) return null;
  return `这件藏品已经按“${from.name}”记了作品和版本，换成“${to.name}”会丢掉这些信息。`;
}
