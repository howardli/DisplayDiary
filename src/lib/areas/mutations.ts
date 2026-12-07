import "server-only";
// 盒子的改动：新建、改名、删除、挪位置、改排序、把藏品放进去。只能在服务器端使用。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上一律叫盒子。读取在 queries.ts。
import { and, asc, desc, eq, isNull, max, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { areas, items } from "../../db/schema.ts";
import { findCategory } from "../categories/queries.ts";
import { AREA_NAME_MAX } from "./model.ts";
import { insertAt, type AreaSort } from "./order.ts";
export type AreaResult = { ok: true; id: string } | { ok: false; error: string };

const fail = (error: string): AreaResult => ({ ok: false, error });

// 名字去掉首尾空白、把连续的空白合成一个之后，不能是空的，也不能太长。
function cleanName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  return name.length === 0 || name.length > AREA_NAME_MAX ? null : name;
}

async function nameTaken(
  spaceId: string,
  name: string,
  exceptAreaId?: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: areas.id })
    .from(areas)
    .where(
      and(
        eq(areas.spaceId, spaceId),
        sql`lower(${areas.name}) = lower(${name})`,
        exceptAreaId ? sql`${areas.id} <> ${exceptAreaId}` : undefined,
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * 新建盒子，放在所有盒子的最后。
 * 可以选择把未装盒里某个类别的藏品一次性放进去，方便一开始建“书”“游戏”这样的盒子。
 */
export async function createArea(
  spaceId: string,
  rawName: string,
  { fillWithCategory }: { fillWithCategory?: string } = {},
): Promise<AreaResult> {
  const name = cleanName(rawName);
  if (!name) return fail(`名字要在 1 到 ${AREA_NAME_MAX} 个字之间`);
  if (await nameTaken(spaceId, name)) {
    return fail("已经有一个叫这个名字的盒子了");
  }

  const [last] = await db
    .select({ order: max(areas.sortOrder) })
    .from(areas)
    .where(eq(areas.spaceId, spaceId));

  const [created] = await db
    .insert(areas)
    .values({ spaceId, name, sortOrder: (last?.order ?? -1) + 1 })
    .returning({ id: areas.id });

  if (fillWithCategory && (await findCategory(spaceId, fillWithCategory))) {
    // 按平时看到的顺序（最近录入的在前）放进去
    const moving = await db
      .select({ id: items.id })
      .from(items)
      .where(
        and(
          eq(items.spaceId, spaceId),
          isNull(items.areaId),
          eq(items.category, fillWithCategory),
        ),
      )
      .orderBy(desc(items.createdAt));
    await writePositions(db, spaceId, created.id, moving.map((row) => row.id));
  }

  return { ok: true, id: created.id };
}

/** 把一个盒子里的藏品改成按某种方式排。 */
export async function setAreaSort(
  spaceId: string,
  areaId: string,
  sort: AreaSort,
): Promise<AreaResult> {
  const [updated] = await db
    .update(areas)
    .set({ sort })
    .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
    .returning({ id: areas.id });
  return updated ? { ok: true, id: areaId } : fail("这个盒子不存在了，请刷新页面");
}

export async function renameArea(
  spaceId: string,
  areaId: string,
  rawName: string,
): Promise<AreaResult> {
  const name = cleanName(rawName);
  if (!name) return fail(`名字要在 1 到 ${AREA_NAME_MAX} 个字之间`);
  if (await nameTaken(spaceId, name, areaId)) {
    return fail("已经有一个叫这个名字的盒子了");
  }

  const [updated] = await db
    .update(areas)
    .set({ name })
    .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
    .returning({ id: areas.id });
  if (!updated) return fail("这个盒子不存在了，请刷新页面");

  return { ok: true, id: areaId };
}

/**
 * 删除盒子。里面的藏品不会被删：每件藏品都要在一个盒子里，所以先把它们整体挪到另一个盒子的最后，再删盒子。
 * 里面有东西时 moveTo 必须是这个空间里别的盒子，不然报错，什么都不动。
 */
export async function deleteArea(
  spaceId: string,
  areaId: string,
  moveTo?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const own = (id: string) => and(eq(areas.id, id), eq(areas.spaceId, spaceId));
    if (!(await tx.select({ id: areas.id }).from(areas).where(own(areaId)).limit(1)).length) {
      return;
    }

    // 盒子里现在的成员，按平时看到的顺序
    const members = (boxId: string) =>
      tx
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.spaceId, spaceId), eq(items.areaId, boxId)))
        .orderBy(asc(items.position), desc(items.createdAt));

    const moving = await members(areaId);
    if (moving.length > 0) {
      const nowhere =
        "这个盒子里还有藏品，要先选一个别的盒子把它们挪过去";
      if (moveTo === undefined || moveTo === areaId) throw new Error(nowhere);
      const target = await tx
        .select({ id: areas.id })
        .from(areas)
        .where(own(moveTo))
        .limit(1);
      if (target.length === 0) throw new Error(nowhere);

      // 排到目标盒子的最后
      const kept = await members(moveTo);
      await writePositions(
        tx,
        spaceId,
        moveTo,
        [...kept, ...moving].map((row) => row.id),
      );
    }

    await tx.delete(areas).where(own(areaId));
  });
}

/**
 * 把一个盒子挪到首页上的第 index 位（从 0 开始）。上下移一格和拖着放到别处都是它。
 * 挪完之后把所有盒子的顺序号重新排一遍，免得出现两个一样的。
 */
export async function moveArea(
  spaceId: string,
  areaId: string,
  index: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: areas.id })
      .from(areas)
      .where(eq(areas.spaceId, spaceId))
      .orderBy(asc(areas.sortOrder), asc(areas.name));
    if (!rows.some((row) => row.id === areaId)) return;

    const order = insertAt(
      rows.map((row) => row.id),
      areaId,
      index,
    );
    for (const [position, id] of order.entries()) {
      await tx.update(areas).set({ sortOrder: position }).where(eq(areas.id, id));
    }
  });
}

export interface Placement {
  // 放进哪个盒子。每件藏品都要在一个盒子里，没有“移出盒子”这一说
  areaId: string;
  // 放在那个盒子的第几位，从 0 开始。
  index: number;
}

/**
 * 把一件藏品放进某个盒子的第几位。拖动、“移到…”下拉框都用它。
 * 目标盒子里的顺序会重新排成 0, 1, 2…，中间不留空位。
 */
export async function placeItem(
  spaceId: string,
  itemId: string,
  { areaId, index }: Placement,
): Promise<void> {
  const [item] = await db
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
    .limit(1);
  if (!item) throw new Error("要移动的藏品不存在");

  const [target] = await db
    .select({ id: areas.id })
    .from(areas)
    .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
    .limit(1);
  if (!target) throw new Error("目标盒子不存在");

  await db.transaction(async (tx) => {
    // 目标盒子里现在的成员，按位置排好。要移动的藏品如果本来就在里面，先把它拿出来。
    const members = await tx
      .select({ id: items.id })
      .from(items)
      .where(eq(items.areaId, areaId))
      .orderBy(asc(items.position), desc(items.createdAt));
    const others = members.map((row) => row.id).filter((id) => id !== itemId);

    await writePositions(tx, spaceId, areaId, insertAt(others, itemId, index));
  });
}

// 事务和普通查询都能当 executor 用
type Executor = Pick<typeof db, "execute">;

/**
 * 让盒子里的藏品正好是 order 这一些，并按这个顺序写上位置。
 * 只会动属于这个空间的藏品。
 */
async function writePositions(
  executor: Executor,
  spaceId: string,
  areaId: string,
  order: string[],
) {
  if (order.length === 0) return;
  const positions = order.map((id, position) => ({ id, position }));
  await executor.execute(
    // SET 的左边不能带表名，所以这里直接写列名
    sql`update ${items}
      set ${sql.identifier(items.areaId.name)} = ${areaId},
          ${sql.identifier(items.position.name)} = v.position
      from jsonb_to_recordset(${JSON.stringify(positions)}::jsonb) as v(id uuid, position int)
      where ${items.id} = v.id and ${items.spaceId} = ${spaceId}`,
  );
}
