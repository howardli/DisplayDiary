// 整理时“移到…”下拉框的规矩（见 box-page.tsx、boxes-home.tsx）：
// 藏品只能移到别的盒子（每件藏品都要在一个盒子里）；盒子可以移到别的盒子里，子盒子还能移回首页顶层。
// 在同级调先后只有拖着排这一条路，所以下拉框里没有“本盒最前、最后”。纯函数，不依赖 React。
import type { Placement } from "@/lib/areas/model";

/** “移到…”下拉框里的一个选项。value 交给 targetOf / boxTargetOf 去读。 */
export interface MoveOption {
  value: string;
  label: string;
}

// 选项的值：盒子编号前面加一个记号；移回首页顶层用固定记号
const TO_AREA = "area:";
const TO_ROOT = "root";

/** 藏品的“移到…”选项：别的每一个盒子（带路径，方便区分不同父盒下的同名子盒）。 */
export function moveOptionsOf(others: { id: string; name: string; path?: string }[]): MoveOption[] {
  return others.map((other) => ({
    value: `${TO_AREA}${other.id}`,
    label: `移到「${other.path ?? other.name}」`,
  }));
}

/**
 * 选了藏品“移到…”里的一项：说出去哪儿，排到那个盒子的最后（给一个足够大的数，服务器会截到最后）。
 * 认不出的值是 null：哪儿都不去。
 */
export function targetOf(choice: string): Placement | null {
  if (!choice.startsWith(TO_AREA)) return null;
  return { areaId: choice.slice(TO_AREA.length), index: Number.MAX_SAFE_INTEGER };
}

/**
 * 盒子的“移到…”选项：合法的目标盒子（调用方已排除自己、当前父盒与后代）。
 * includeRoot 为 true 时（子盒子）最前面多一项“移到首页”。
 */
export function boxMoveOptionsOf(
  targets: { id: string; name: string; path?: string }[],
  includeRoot: boolean,
): MoveOption[] {
  const options: MoveOption[] = [];
  if (includeRoot) options.push({ value: TO_ROOT, label: "移到首页" });
  for (const target of targets) {
    options.push({
      value: `${TO_AREA}${target.id}`,
      label: `移到「${target.path ?? target.name}」`,
    });
  }
  return options;
}

/** 选了盒子“移到…”里的一项：返回新的 parentId（null 表示首页顶层）；认不出时返回 null。 */
export function boxTargetOf(choice: string): { parentId: string | null } | null {
  if (choice === TO_ROOT) return { parentId: null };
  if (choice.startsWith(TO_AREA)) return { parentId: choice.slice(TO_AREA.length) };
  return null;
}
