// 标签的数据结构。界面要用，所以这里不连数据库；读写在 queries.ts 里。

/** 正在被人用的一个标签。 */
export interface UsedTag {
  id: string;
  name: string;
  // 有几件藏品在用
  count: number;
}
