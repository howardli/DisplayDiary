import "server-only";
// 盒子的改动：新建、改名、删除、同级挪位置、跨层移动盒子、改排序、把藏品放进去。只能在服务器端使用。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上叫盒子。读取在 queries.ts。
//
// 顺序只有一条规矩：看到的顺序就是顺序。自动排的时候挪了，看到的顺序加上这一下就成了它自己的顺序，
// 排序改成手动排列（见 freezeBoxOrder、freezeItemOrder）。只换排序不动位置。
import { and, asc, desc, eq, isNull, max, sql } from "drizzle-orm";
import { isUniqueViolation, nameTaken } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { spaces } from "../../db/base.ts";
import { areas, items } from "../../db/schema.ts";
import type { DbExecutor } from "../../db/types.ts";
import { fail, type ActionResult } from "../core/result.ts";
import { cleanName, isUuid } from "../core/text.ts";
import { findCategory } from "../categories/queries.ts";
import { AREA_NAME_MAX, type AreaResult, type Placement } from "./model.ts";
import { insertAt, type AreaSort, type BoxSort } from "./order.ts";
import { boxOrderOf, boxSortOf, orderOf, sortOf } from "./queries.ts";
import { canReparent, checkDeleteMove } from "./tree.ts";

const ownArea = (spaceId: string, areaId: string) =>
  and(eq(areas.id, areaId), eq(areas.spaceId, spaceId));

const siblingScope = (spaceId: string, parentId: string | null) =>
  and(
    eq(areas.spaceId, spaceId),
    parentId === null ? isNull(areas.parentId) : eq(areas.parentId, parentId),
  )!;

const spaceAreaNodes = (tx: DbExecutor, spaceId: string) =>
  tx
    .select({
      id: areas.id,
      name: areas.name,
      parentId: areas.parentId,
      sort: areas.sort,
      sortOrder: areas.sortOrder,
    })
    .from(areas)
    .where(eq(areas.spaceId, spaceId))
    .orderBy(asc(areas.sortOrder), asc(areas.name))
    // 锁住本空间的盒子树，防止两个并发事务按旧快照各自放行防环校验后形成 A↔B 环
    .for("update");

const itemIdsIn = async (tx: DbExecutor, spaceId: string, areaId: string, sort: AreaSort) =>
  (
    await tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.spaceId, spaceId), eq(items.areaId, areaId)))
      .orderBy(...orderOf(sort))
  ).map((row) => row.id);

const nextSortOrder = async (tx: DbExecutor, spaceId: string, parentId: string | null) => {
  const [last] = await tx
    .select({ order: max(areas.sortOrder) })
    .from(areas)
    .where(siblingScope(spaceId, parentId));
  return (last?.order ?? -1) + 1;
};

const areaNameTaken = (
  executor: DbExecutor,
  spaceId: string,
  parentId: string | null,
  name: string,
  exceptAreaId?: string,
) =>
  nameTaken(executor, areas, {
    scope: siblingScope(spaceId, parentId),
    id: areas.id,
    name: areas.name,
    value: name,
    exceptId: exceptAreaId,
  });

/** 新建盒子，放在同级（首页，或者指定父盒子）的最后。顶层新建时可顺便放进未装盒里某类别的旧藏品。 */
export async function createArea(
  spaceId: string,
  rawName: string,
  { parentId = null, fillWithCategory }: { parentId?: string | null; fillWithCategory?: string } = {},
): Promise<AreaResult> {
  const name = cleanName(rawName, AREA_NAME_MAX);
  if (!name) return fail(`名字要在 1 到 ${AREA_NAME_MAX} 个字之间`);

  if (parentId !== null) {
    if (!isUuid(parentId)) return fail("父盒子不存在了，请刷新页面");
    const [parent] = await db.select({ id: areas.id }).from(areas).where(ownArea(spaceId, parentId)).limit(1);
    if (!parent) return fail("父盒子不存在了，请刷新页面");
  }
  if (await areaNameTaken(db, spaceId, parentId, name)) {
    return fail("已经有一个叫这个名字的盒子了");
  }

  const canFill = Boolean(
    parentId === null && fillWithCategory && (await findCategory(spaceId, fillWithCategory)),
  );
  try {
    const id = await db.transaction(async (tx) => {
      const sortOrder = await nextSortOrder(tx, spaceId, parentId);
      const [created] = await tx
        .insert(areas)
        .values({ spaceId, parentId, name, sortOrder })
        .returning({ id: areas.id });

      if (canFill && fillWithCategory) {
        const moving = await tx
          .select({ id: items.id })
          .from(items)
          .where(and(eq(items.spaceId, spaceId), isNull(items.areaId), eq(items.category, fillWithCategory)))
          .orderBy(desc(items.createdAt));
        await writePositions(tx, spaceId, created.id, moving.map((row) => row.id));
      }
      return created.id;
    });
    return { ok: true, id };
  } catch (error) {
    if (isUniqueViolation(error)) return fail("已经有一个叫这个名字的盒子了");
    console.error("盒子没有保存成功", error);
    return fail("没有保存成功，请稍后再试");
  }
}

/** 改一个盒子里的藏品按什么排。只换排法，不动藏品的位置。 */
export async function setAreaSort(
  spaceId: string,
  areaId: string,
  sort: AreaSort,
): Promise<AreaResult> {
  if (!isUuid(areaId)) return fail("这个盒子不存在了，请刷新页面");
  const [updated] = await db
    .update(areas)
    .set({ sort })
    .where(ownArea(spaceId, areaId))
    .returning({ id: areas.id });
  return updated ? { ok: true, id: areaId } : fail("这个盒子不存在了，请刷新页面");
}

/** 改首页的盒子按什么排。只换排法，不动盒子自己的顺序号。 */
export async function setBoxSort(spaceId: string, sort: BoxSort): Promise<AreaResult> {
  const [updated] = await db
    .update(spaces)
    .set({ boxSort: sort })
    .where(eq(spaces.id, spaceId))
    .returning({ id: spaces.id });
  return updated ? { ok: true, id: spaceId } : fail("这个空间不存在了，请刷新页面");
}

export async function renameArea(spaceId: string, areaId: string, rawName: string): Promise<AreaResult> {
  const name = cleanName(rawName, AREA_NAME_MAX);
  if (!name) return fail(`名字要在 1 到 ${AREA_NAME_MAX} 个字之间`);
  if (!isUuid(areaId)) return fail("这个盒子不存在了，请刷新页面");

  const [current] = await db
    .select({ id: areas.id, parentId: areas.parentId })
    .from(areas)
    .where(ownArea(spaceId, areaId))
    .limit(1);
  if (!current) return fail("这个盒子不存在了，请刷新页面");
  if (await areaNameTaken(db, spaceId, current.parentId, name, areaId)) {
    return fail("已经有一个叫这个名字的盒子了");
  }

  try {
    const [updated] = await db
      .update(areas)
      .set({ name })
      .where(ownArea(spaceId, areaId))
      .returning({ id: areas.id });
    return updated ? { ok: true, id: areaId } : fail("这个盒子不存在了，请刷新页面");
  } catch (error) {
    if (isUniqueViolation(error)) return fail("已经有一个叫这个名字的盒子了");
    console.error("盒子重命名没有保存成功", error);
    return fail("没有保存成功，请稍后再试");
  }
}

/**
 * 删除盒子。里面的直接藏品和直接子盒子都不会被删，先一起挪到 moveTo 再删盒子。
 * 校验规则见 tree.ts 的 checkDeleteMove。
 */
export async function deleteArea(
  spaceId: string,
  areaId: string,
  moveTo?: string | null,
): Promise<AreaResult> {
  try {
    return await db.transaction(async (tx) => {
      const nodes = await spaceAreaNodes(tx, spaceId);
      const box = nodes.find((node) => node.id === areaId);
      if (!box) return { ok: true, id: areaId };

      const movingItems = await itemIdsIn(tx, spaceId, areaId, sortOf(box));
      const movingChildren = nodes.filter((node) => node.parentId === areaId);
      const refusal = checkDeleteMove(nodes, areaId, {
        hasItems: movingItems.length > 0,
        moveTo,
      });
      if (refusal) return fail(refusal);

      if (movingItems.length > 0 && typeof moveTo === "string") {
        const kept = await itemIdsIn(tx, spaceId, moveTo, "manual");
        await writePositions(tx, spaceId, moveTo, [...kept, ...movingItems]);
      }

      if (movingChildren.length > 0) {
        const targetParentId = moveTo ?? null;
        // 再用数据库 lower() 复核一次重名，与唯一索引大小写折叠规则完全一致（避免特殊 Unicode 与 JS toLowerCase 偏差）
        const targetNode =
          targetParentId === null ? null : nodes.find((node) => node.id === targetParentId) ?? null;
        for (const child of movingChildren) {
          if (await areaNameTaken(tx, spaceId, targetParentId, child.name, areaId)) {
            const where = targetNode ? `「${targetNode.name}」` : "首页";
            return fail(`${where}里已经有一个叫「${child.name}」的盒子了，请先改名或换一个位置`);
          }
        }
        const start = await nextSortOrder(tx, spaceId, targetParentId);
        await moveChildrenTo(
          tx,
          spaceId,
          targetParentId,
          movingChildren.map((child, index) => ({ id: child.id, position: start + index })),
        );
      }

      await tx.delete(areas).where(ownArea(spaceId, areaId));
      return { ok: true, id: areaId };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail("目标位置已经有一个同名的盒子了，请先改名或换一个位置");
    }
    console.error("删除盒子没有成功", error);
    return fail("没有删除成功，请稍后再试");
  }
}

/** 把一个盒子挪到同级（首页，或者同一个父盒子）的第 index 位（从 0 开始）。 */
export async function moveArea(
  spaceId: string,
  areaId: string,
  index: number,
): Promise<ActionResult> {
  if (!isUuid(areaId)) return fail("这个盒子不存在了，请刷新页面");
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: areas.id, parentId: areas.parentId })
      .from(areas)
      .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
      .limit(1);
    if (!target) return fail("这个盒子不存在了，请刷新页面");

    const seen = target.parentId === null ? await boxSortOf(tx, spaceId) : "manual";
    if (seen !== "manual") await freezeBoxOrder(tx, spaceId, seen);

    const rows = await tx
      .select({ id: areas.id })
      .from(areas)
      .where(siblingScope(spaceId, target.parentId))
      .orderBy(asc(areas.sortOrder), asc(areas.name));
    if (!rows.some((row) => row.id === areaId)) return fail("这个盒子不存在了，请刷新页面");

    await writeBoxOrder(tx, spaceId, insertAt(rows.map((row) => row.id), areaId, index));
    if (seen !== "manual") {
      await tx.update(spaces).set({ boxSort: "manual" }).where(eq(spaces.id, spaceId));
    }
    return { ok: true };
  });
}

/** 把一个盒子移到另一个盒子里，或者移回首页顶层（targetParentId 为 null），排在目标层级最后。 */
export async function reparentArea(
  spaceId: string,
  areaId: string,
  targetParentId: string | null,
): Promise<AreaResult> {
  try {
    return await db.transaction(async (tx) => {
      const nodes = await spaceAreaNodes(tx, spaceId);
      const area = nodes.find((node) => node.id === areaId);
      if (!area) return fail("要移动的盒子不存在了，请刷新页面");
      if (area.parentId === targetParentId) return { ok: true, id: areaId };

      const target =
        targetParentId === null ? null : nodes.find((node) => node.id === targetParentId) ?? null;
      if (targetParentId !== null && !target) return fail("目标盒子不存在了，请刷新页面");
      if (!canReparent(nodes, areaId, targetParentId)) {
        return fail("不能把盒子放进它自己或它的子盒子里");
      }
      if (await areaNameTaken(tx, spaceId, targetParentId, area.name, areaId)) {
        const where = target ? `「${target.name}」` : "首页";
        return fail(`${where}里已经有一个叫「${area.name}」的盒子了`);
      }

      const sortOrder = await nextSortOrder(tx, spaceId, targetParentId);
      await tx
        .update(areas)
        .set({ parentId: targetParentId, sortOrder })
        .where(ownArea(spaceId, areaId));

      return { ok: true, id: areaId };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("目标位置已经有一个同名的盒子了");
    console.error("移动盒子没有成功", error);
    return fail("没有移动成功，请稍后再试");
  }
}

/** 把一件藏品放进某个盒子的第几位。同盒自动排时先定住看到的先后再改手动排列。 */
export async function placeItem(
  spaceId: string,
  itemId: string,
  { areaId, index }: Placement,
): Promise<ActionResult> {
  if (!isUuid(itemId)) return fail("要移动的藏品不存在了，请刷新页面");
  if (!isUuid(areaId)) return fail("目标盒子不存在了，请刷新页面");
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select({ id: items.id, areaId: items.areaId })
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
      .for("update")
      .limit(1);
    if (!item) return fail("要移动的藏品不存在了，请刷新页面");

    const [target] = await tx
      .select({ id: areas.id, sort: areas.sort })
      .from(areas)
      .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
      .for("update")
      .limit(1);
    if (!target) return fail("目标盒子不存在了，请刷新页面");

    const seen = item.areaId === areaId ? sortOf(target) : "manual";
    if (seen !== "manual") {
      await writePositions(tx, spaceId, areaId, await itemIdsIn(tx, spaceId, areaId, seen));
    }

    const others = (await itemIdsIn(tx, spaceId, areaId, "manual")).filter((id) => id !== itemId);
    await writePositions(tx, spaceId, areaId, insertAt(others, itemId, index));
    if (seen !== "manual") {
      await tx.update(areas).set({ sort: "manual" }).where(eq(areas.id, areaId));
    }
    return { ok: true };
  });
}

async function writeBoxOrder(tx: DbExecutor, spaceId: string, order: string[]) {
  if (order.length === 0) return;
  const positions = order.map((id, position) => ({ id, position }));
  await tx.execute(
    sql`update ${areas}
      set ${sql.identifier(areas.sortOrder.name)} = v.position
      from jsonb_to_recordset(${JSON.stringify(positions)}::jsonb) as v(id uuid, position int)
      where ${areas.id} = v.id and ${areas.spaceId} = ${spaceId}`,
  );
}

async function moveChildrenTo(
  tx: DbExecutor,
  spaceId: string,
  targetParentId: string | null,
  positions: { id: string; position: number }[],
) {
  if (positions.length === 0) return;
  await tx.execute(
    sql`update ${areas}
      set ${sql.identifier(areas.parentId.name)} = ${targetParentId}::uuid,
          ${sql.identifier(areas.sortOrder.name)} = v.position
      from jsonb_to_recordset(${JSON.stringify(positions)}::jsonb) as v(id uuid, position int)
      where ${areas.id} = v.id and ${areas.spaceId} = ${spaceId}`,
  );
}

async function freezeBoxOrder(tx: DbExecutor, spaceId: string, sort: BoxSort) {
  const rows = await tx
    .select({ id: areas.id })
    .from(areas)
    .where(siblingScope(spaceId, null))
    .orderBy(...boxOrderOf(sort));
  await writeBoxOrder(tx, spaceId, rows.map((row) => row.id));
}

async function writePositions(executor: DbExecutor, spaceId: string, areaId: string, order: string[]) {
  if (order.length === 0) return;
  const positions = order.map((id, position) => ({ id, position }));
  await executor.execute(
    sql`update ${items}
      set ${sql.identifier(items.areaId.name)} = ${areaId},
          ${sql.identifier(items.position.name)} = v.position
      from jsonb_to_recordset(${JSON.stringify(positions)}::jsonb) as v(id uuid, position int)
      where ${items.id} = v.id and ${items.spaceId} = ${spaceId}`,
  );
}
