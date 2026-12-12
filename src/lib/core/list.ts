// 列表里挪动某一项的位置：不改原数组，返回一个新的。表单里的照片、类别、模板字段都用它。

/** 把下标为 index 的那一项往前（-1）或者往后（1）挪一位；挪不动（越界）时原样返回。 */
export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return [...list];
  }
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** 把满足 match 的那一项往前（-1）或往后（1）挪一位；找不到或挪不动时原样返回。 */
export function moveMatching<T>(
  list: readonly T[],
  match: (item: T) => boolean,
  delta: -1 | 1,
): T[] {
  const index = list.findIndex(match);
  return index < 0 ? [...list] : moveItem(list, index, delta);
}
