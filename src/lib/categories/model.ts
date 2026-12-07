// 类别和模板之间的关系。服务器页面、浏览器组件共用，都是不查数据库的纯函数。
//
// 类别是录入时选的分类，存在 categories 表里；每个类别用一个模板，模板决定要填哪些字段。
// 两样东西各自独立：几个类别可以共用一个模板，改了模板的字段，用它的类别都跟着变。
// 模板本身见 src/lib/templates/。
// 其余的东西没有类别，自由添加，记在 other 这一个下面，没有模板。

/** 自由添加的藏品记在这个类别下。它是内置的，不能改名、删除或藏起来。 */
export const FREE_CATEGORY_ID = "other";

/** 类别名字最多这么多个字。新建、改名时的输入框和服务器上的检查都用它。 */
export const CATEGORY_NAME_MAX = 40;

/** 交给浏览器组件的类别信息，都是可以直接序列化的普通值。 */
export interface CategoryInfo {
  id: string;
  name: string;
  // 用哪个模板。自由添加没有模板
  templateId: string | null;
  hidden: boolean;
}

/**
 * 内置的类别：书籍、唱片、游戏，加上自由添加。编号和自带模板的名字相同，
 * 由数据库迁移带进表里（0004_built_in_categories.sql）。
 */
export const BUILT_IN_CATEGORY_IDS: readonly string[] = ["book", "music", "game", FREE_CATEGORY_ID];

/** 是不是内置的类别。内置的不能改名、删除，只能藏起来或者挪位置。 */
export const isBuiltInCategory = (id: string): boolean => BUILT_IN_CATEGORY_IDS.includes(id);

/** 这是不是自由添加，也就是没有选类别、没有模板、只有藏品一层的。 */
export const isFreeCategory = (
  category: Pick<CategoryInfo, "id" | "templateId"> | undefined | null,
): boolean => !category || category.id === FREE_CATEGORY_ID || category.templateId === null;

/**
 * 用某个模板的类别里挑一个：没藏起来的、排在最前的那个；都藏起来了就用排在最前的那个。
 * 从添加页搜到一个作品或版本、带着它进表单时用：作品认的是模板，表单要的是类别。
 * 没有用这个模板的类别时返回 undefined。
 */
export function categoryForTemplate(
  categories: readonly CategoryInfo[],
  templateId: string,
): CategoryInfo | undefined {
  const using = categories.filter((category) => category.templateId === templateId);
  return using.find((category) => !category.hidden) ?? using[0];
}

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
 * 自由添加的没有作品和版本，换成什么都行。选了类别的都有作品和版本，
 * 作品是按模板记的，所以只有用同一个模板的类别之间才能互换（比如“书籍”和“画册”），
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
  // 记着作品和版本，原来的类别却认不出来了，不知道换掉会不会丢东西，按会丢处理
  if (!from || isFreeCategory(from)) {
    return `这件藏品记着版本，不能换成“${to.name}”`;
  }
  if (from.templateId === to.templateId) return null;
  return `这件藏品已经按“${from.name}”记了基本信息和版本，换成“${to.name}”会丢掉这些信息。`;
}
