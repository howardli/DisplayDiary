// 盒子里把藏品挪到别处的规矩（见 box-page.tsx）：“移到…”下拉框里每一项说的是去哪儿，在本地怎么挪。
// 纯函数，不依赖 React。首页整理盒子只是拖着排先后，用不上这些。
import { insertAt } from "@/lib/areas/order";

// “移到…”下拉框里各个选项的值
const TO_START = "start";
const TO_END = "end";
const TO_AREA = "area:";

/** 藏品要去的地方：哪个盒子的第几位。每件藏品都要在一个盒子里，没有“移出盒子”这一说。 */
export interface Target {
  areaId: string;
  index: number;
}

/** “移到…”下拉框里的一个选项。value 交给 targetOf 去读。 */
export interface MoveOption {
  value: string;
  label: string;
}

/**
 * “移到…”里的选项：有自己顺序的盒子（sortable，手动排的、自动排的都算）才有“本盒最前、最后”，再加上别的每一个盒子。
 * others 是别的盒子。
 */
export function moveOptionsOf(
  sortable: boolean,
  others: { id: string; name: string }[],
): MoveOption[] {
  return [
    ...(sortable
      ? [
          { value: TO_START, label: "本盒最前" },
          { value: TO_END, label: "本盒最后" },
        ]
      : []),
    ...others.map((other) => ({ value: `${TO_AREA}${other.id}`, label: `移到「${other.name}」` })),
  ];
}

/**
 * 选了“移到…”里的一项：说出去哪儿。
 * 哪儿都不去时是 null：选的还是本盒；“最前、最后”只出现在有自己顺序的盒子里，那一定是个真的盒子，
 * 在“未装盒”（boxId 为 null）里碰到它也是哪儿都不去。
 */
export function targetOf(choice: string, boxId: string | null): Target | null {
  if (choice === TO_START || choice === TO_END) {
    if (boxId === null) return null;
    // “最后”给一个足够大的数，服务器会把它截到最后
    return { areaId: boxId, index: choice === TO_START ? 0 : Number.MAX_SAFE_INTEGER };
  }
  if (!choice.startsWith(TO_AREA)) return null;
  const areaId = choice.slice(TO_AREA.length);
  return areaId === boxId ? null : { areaId, index: Number.MAX_SAFE_INTEGER };
}

/**
 * 在本地的顺序里挪动一件藏品（见 targetOf）：还在这个盒子里就是换位置，去别的盒子就是从这里拿走。
 * boxId 为 null 是在“未装盒”里整理：那儿的藏品只能挪进盒子，一律从这儿拿走。
 * 返回新的顺序，不改动传进来的那一个。
 */
export function moveInDraft(
  order: string[],
  cardId: string,
  boxId: string | null,
  target: Target,
): string[] {
  // 不在这儿的不动
  if (!order.includes(cardId)) return order;
  if (target.areaId !== boxId) return order.filter((id) => id !== cardId);
  return insertAt(order, cardId, target.index);
}
