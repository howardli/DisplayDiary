/**
 * 把一件藏品放进列表的第 index 位。
 * 藏品原来就在列表里时，先把它拿出来再放回去，所以也能用来调整顺序。
 * index 超出范围时放到最前或者最后；不是有效数字时放到最后。
 * 返回新的列表，不改动传进来的那一个。
 */
export function insertAt<T>(list: readonly T[], item: T, index: number): T[] {
  const others = list.filter((entry) => entry !== item);
  const at = Number.isFinite(index)
    ? Math.max(0, Math.min(Math.trunc(index), others.length))
    : others.length;
  const next = [...others];
  next.splice(at, 0, item);
  return next;
}
