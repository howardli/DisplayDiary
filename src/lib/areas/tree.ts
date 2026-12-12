// 盒子树的纯计算：树形展开与路径拼接、祖先链、子树遍历、移动/删除防环过滤、子树件数汇总与封面预览选取。
// 不依赖数据库或 React，服务器查询、写库校验和浏览器组件共用。
import type { BoxCrumb, BoxOption } from "./model.ts";

/** 树计算所需的最小盒子节点。 */
export interface AreaTreeNode {
  id: string;
  name: string;
  parentId: string | null;
}

/** 层级路径之间的分隔符：在下拉框和详情徽标里区分同名子盒（如“书房 / 上层”）。 */
export const BOX_PATH_SEP = " / ";

/**
 * 把扁平的盒子列表按 parentId 分组，保留每组内部的原始先后。
 * 万一某个节点的 parentId 不在列表中，归入顶层（null），避免节点丢失。
 */
export function childrenMapOf<T extends AreaTreeNode>(
  nodes: readonly T[],
): Map<string | null, T[]> {
  const existing = new Set(nodes.map((node) => node.id));
  const groups = new Map<string | null, T[]>();
  for (const node of nodes) {
    const parent = node.parentId && existing.has(node.parentId) ? node.parentId : null;
    const list = groups.get(parent);
    if (list) list.push(node);
    else groups.set(parent, [node]);
  }
  return groups;
}

/**
 * 按先序遍历把盒子树展开成扁平清单，同时算出深度和路径。
 * 调用方先排好各同级的顺序（顶层按空间 boxSort，子级按 sortOrder），展开后的清单就保持同一个层级顺序。
 */
export function flattenAreaTree<T extends AreaTreeNode>(nodes: readonly T[]): BoxOption[] {
  const byParent = childrenMapOf(nodes);
  const result: BoxOption[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, prefix: string, depth: number) => {
    for (const node of byParent.get(parentId) ?? []) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      const path = prefix ? `${prefix}${BOX_PATH_SEP}${node.name}` : node.name;
      result.push({ id: node.id, name: node.name, parentId, path, depth });
      walk(node.id, path, depth + 1);
    }
  };

  walk(null, "", 0);
  return result;
}

/**
 * 从顶层到 id 直接父盒子的祖先链（不含 id 自己），用来画盒子页面顶上的面包屑。
 * 顶层盒子返回空数组。带防环保护，防止脏数据死循环。
 */
export function ancestorsOf<T extends AreaTreeNode>(
  nodes: readonly T[],
  id: string,
): BoxCrumb[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chain: BoxCrumb[] = [];
  const visited = new Set<string>([id]);
  let current = byId.get(id)?.parentId ?? null;

  while (current && !visited.has(current)) {
    const node = byId.get(current);
    if (!node) break;
    visited.add(node.id);
    chain.push({ id: node.id, name: node.name });
    current = node.parentId;
  }

  return chain.reverse();
}

/**
 * 按先序遍历返回以 rootId 为根的整棵子树所有盒子编号（含 rootId 自己）。
 * 用于盒内搜索范围、子树藏品计数汇总和封面预览顺次补足。
 */
export function subtreeIdsOf<T extends AreaTreeNode>(
  nodes: readonly T[],
  rootId: string,
): string[] {
  const byParent = childrenMapOf(nodes);
  const result: string[] = [];
  const visited = new Set<string>();

  const walk = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    result.push(id);
    for (const child of byParent.get(id) ?? []) {
      walk(child.id);
    }
  };

  walk(rootId);
  return result;
}

/** rootId 所有后代盒子的编号集合（不含 rootId 自己）。 */
export function descendantIdsOf<T extends AreaTreeNode>(
  nodes: readonly T[],
  rootId: string,
): Set<string> {
  const descendants = new Set(subtreeIdsOf(nodes, rootId));
  descendants.delete(rootId);
  return descendants;
}

/**
 * 能不能把 areaId 放进 targetParentId 里（null 表示移回首页顶层）。
 * 不能放进自己，也不能放进自己的任意后代盒子里，否则会成环。
 */
export function canReparent<T extends AreaTreeNode>(
  nodes: readonly T[],
  areaId: string,
  targetParentId: string | null,
): boolean {
  if (targetParentId === null) return true;
  if (targetParentId === areaId) return false;
  return !descendantIdsOf(nodes, areaId).has(targetParentId);
}

/**
 * 整理时把一个盒子“移到…”别的盒子时可选的目标：排除自己、当前父盒（本来就在里面）以及所有后代。
 */
export function reparentTargetsOf<T extends AreaTreeNode & { path: string }>(
  options: readonly T[],
  areaId: string,
): T[] {
  const self = options.find((option) => option.id === areaId);
  const blocked = new Set(subtreeIdsOf(options, areaId));
  if (self?.parentId) blocked.add(self.parentId);
  return options.filter((option) => !blocked.has(option.id));
}

/**
 * 删除一个盒子时，里面的藏品和子盒子可以挪去的目标盒子：排除自己和所有后代（不能挪到自己的后代，否则成环）。
 * 注意：当前父盒本身是合法目标。
 */
export function deleteTargetsOf<T extends AreaTreeNode & { path: string }>(
  options: readonly T[],
  areaId: string,
): T[] {
  const blocked = new Set(subtreeIdsOf(options, areaId));
  return options.filter((option) => !blocked.has(option.id));
}

/**
 * 校验删除 areaId 时把里面的直接藏品/直接子盒子挪到 moveTo 是否合法：
 * - 有直接藏品时，moveTo 必须是另一个非自身、非后代的盒子；
 * - 只有子盒子时，moveTo 可以是 null（挪回首页顶层）或另一个非自身、非后代的盒子；
 * - 要挪走的子盒子不能和目标位置已有的子盒子重名（不分大小写）。
 * 合法时返回 null，否则返回给用户看的一句错误说明。
 */
export function checkDeleteMove<T extends AreaTreeNode>(
  nodes: readonly T[],
  areaId: string,
  {
    hasItems,
    moveTo,
  }: {
    hasItems: boolean;
    moveTo: string | null | undefined;
  },
): string | null {
  const movingChildren = nodes.filter((node) => node.parentId === areaId);
  const targetParentId: string | null = moveTo ?? null;
  const targetNode =
    targetParentId === null ? null : nodes.find((node) => node.id === targetParentId) ?? null;

  if (hasItems) {
    if (typeof moveTo !== "string" || !targetNode || !canReparent(nodes, areaId, moveTo)) {
      return "这个盒子里还有藏品，要先选一个别的盒子把它们挪过去";
    }
  } else if (movingChildren.length > 0) {
    if (moveTo === undefined) return "这个盒子里还有子盒子，要先选把它们挪到哪里";
    if (moveTo !== null && (!targetNode || !canReparent(nodes, areaId, moveTo))) {
      return "这个盒子里还有子盒子，要先选把它们挪到哪里";
    }
  }

  if (movingChildren.length > 0) {
    const existingNames = new Set(
      nodes
        .filter((node) => node.parentId === targetParentId && node.id !== areaId)
        .map((node) => node.name.toLowerCase()),
    );
    const conflict = movingChildren.find((child) => existingNames.has(child.name.toLowerCase()));
    if (conflict) {
      const where = targetNode ? `「${targetNode.name}」` : "首页";
      return `${where}里已经有一个叫「${conflict.name}」的盒子了，请先改名或换一个位置`;
    }
  }

  return null;
}

/** 整棵子树（含自己和所有子盒子）里的藏品总数。 */
export function subtreeTotalOf<T extends AreaTreeNode>(
  nodes: readonly T[],
  rootId: string,
  directCounts: ReadonlyMap<string | null, number>,
): number {
  let total = 0;
  for (const id of subtreeIdsOf(nodes, rootId)) {
    total += directCounts.get(id) ?? 0;
  }
  return total;
}

/**
 * 为一批盒子生成封面预览时，最少需要查询哪些盒子的直接藏品：
 * 对每个盒子按先序遍历子树，只挑有直接藏品的盒子，累计够 limit 件就停下，避免把整棵大树的无关节点都查出来。
 */
export function previewSourceIds<T extends AreaTreeNode>(
  nodes: readonly T[],
  rootIds: readonly string[],
  directCounts: ReadonlyMap<string | null, number>,
  limit: number,
): string[] {
  const needed = new Set<string>();
  for (const rootId of rootIds) {
    let remaining = limit;
    for (const id of subtreeIdsOf(nodes, rootId)) {
      if (remaining <= 0) break;
      const count = directCounts.get(id) ?? 0;
      if (count <= 0) continue;
      needed.add(id);
      remaining -= count;
    }
  }
  return [...needed];
}

/**
 * 按先序从自己和子盒子的直接预览里顺次拼出最多 limit 张封面：
 * 自己排在最前的几件优先，不够再依次从子盒子补足。
 */
export function pickSubtreePreview<T extends AreaTreeNode, P>(
  nodes: readonly T[],
  rootId: string,
  directPreviews: ReadonlyMap<string, readonly P[]>,
  limit: number,
): P[] {
  const picked: P[] = [];
  for (const id of subtreeIdsOf(nodes, rootId)) {
    for (const entry of directPreviews.get(id) ?? []) {
      picked.push(entry);
      if (picked.length >= limit) return picked;
    }
  }
  return picked;
}
