// 盒子里“移到…”下拉框的规矩（见 box-page.tsx）：每一项是别的一个盒子，藏品挪过去排在那个盒子的最后。
// 在自己的盒子里调先后只有拖着排这一条路，所以下拉框里没有“本盒最前、最后”。
// 纯函数，不依赖 React。首页整理盒子只是拖着排先后，用不上这些。

/** “移到…”下拉框里的一个选项。value 交给 targetOf 去读。 */
export interface MoveOption {
  value: string;
  label: string;
}

/**
 * 藏品要去的地方：哪个盒子的第几位。每件藏品都要在一个盒子里，没有“移出盒子”这一说。
 * 和服务器上要的一样（src/lib/areas/mutations.ts 的 Placement）：那个文件只能在服务器上用，这里照着写一份。
 */
export interface Target {
  areaId: string;
  index: number;
}

// 选项的值：盒子编号前面加一个记号
const TO_AREA = "area:";

/** “移到…”里的选项：别的每一个盒子。others 是别的盒子。 */
export function moveOptionsOf(others: { id: string; name: string }[]): MoveOption[] {
  return others.map((other) => ({ value: `${TO_AREA}${other.id}`, label: `移到「${other.name}」` }));
}

/**
 * 选了“移到…”里的一项：说出去哪儿，排到那个盒子的最后（给一个足够大的数，服务器会截到最后）。
 * 认不出的值是 null：哪儿都不去。
 */
export function targetOf(choice: string): Target | null {
  if (!choice.startsWith(TO_AREA)) return null;
  return { areaId: choice.slice(TO_AREA.length), index: Number.MAX_SAFE_INTEGER };
}
