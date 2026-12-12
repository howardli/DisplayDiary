import "server-only";
// 盒子的改动：新建、改名、删除、挪位置、改排序（盒子里藏品的，和首页盒子的）、把藏品放进去。只能在服务器端使用。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上叫盒子。读取在 queries.ts。
//
// 顺序只有一条规矩：看到的顺序就是顺序。盒子（或者盒里的藏品）按名称、时间自动排的时候，照样能挪；
// 挪了之后，看到的顺序加上这一下就成了它自己的顺序，排序改成手动排列。所以自动排的时候位置不跟着变，
// 只在挪动的那一刻才按看到的顺序写进去（见下面带 freeze 字样的两个函数）。
// 只换排序不动位置：手动排列给人看的是自己排出来的那个顺序，换了排序清单就得跟着变；
// 要是改回手动排列时把眼前的顺序定下来，手动排列就和刚才那种排序一模一样，再切回来清单不动，像是失效了。
import { and, asc, desc, eq, isNull, max, sql } from "drizzle-orm";
import { isUniqueViolation, nameTaken } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { spaces } from "../../db/base.ts";
import { areas, items } from "../../db/schema.ts";
import type { DbExecutor } from "../../db/types.ts";
import { fail } from "../core/result.ts";
import { cleanName } from "../core/text.ts";
import { findCategory } from "../categories/queries.ts";
import { AREA_NAME_MAX, type AreaResult, type Placement } from "./model.ts";
import { insertAt, type AreaSort, type BoxSort } from "./order.ts";
import { boxOrderOf, boxSortOf, orderOf, sortOf } from "./queries.ts";

const areaNameTaken = (spaceId: string, name: string, exceptAreaId?: string) =>
  nameTaken(db, areas, {
    scope: eq(areas.spaceId, spaceId),
    id: areas.id,
    name: areas.name,
    value: name,
    exceptId: exceptAreaId,
  });

/**
 * 新建盒子，放在所有盒子的最后。
 * 可以选择把未装盒里某个类别的藏品一次性放进去，方便一开始建“书”“游戏”这样的盒子。
 */
export async function createArea(
  spaceId: string,
  rawName: string,
  { fillWithCategory }: { fillWithCategory?: string } = {},
): Promise<AreaResult> {
  const name = cleanName(rawName, AREA_NAME_MAX);
  if (!name) return fail(`名字要在 1 到 ${AREA_NAME_MAX} 个字之间`);
  if (await areaNameTaken(spaceId, name)) {
    return fail("已经有一个叫这个名字的盒子了");
  }

  const canFill = Boolean(fillWithCategory && (await findCategory(spaceId, fillWithCategory)));
  try {
    const id = await db.transaction(async (tx) => {
      const [last] = await tx
        .select({ order: max(areas.sortOrder) })
        .from(areas)
        .where(eq(areas.spaceId, spaceId));

      const [created] = await tx
        .insert(areas)
        .values({ spaceId, name, sortOrder: (last?.order ?? -1) + 1 })
        .returning({ id: areas.id });

      if (canFill && fillWithCategory) {
        // 按平时看到的顺序（最近录入的在前）放进去
        const moving = await tx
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

/**
 * 把一个盒子里的藏品改成按某种方式排。只换排法，不动藏品的位置：
 * 改回手动排列时，看到的又是自己排出来的那个顺序。
 */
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

/**
 * 改首页的盒子按什么排。只换排法，不动盒子自己的顺序号：改回手动排列时，看到的又是自己排出来的那个顺序。
 */
export async function setBoxSort(spaceId: string, sort: BoxSort): Promise<AreaResult> {
  const [updated] = await db
    .update(spaces)
    .set({ boxSort: sort })
    .where(eq(spaces.id, spaceId))
    .returning({ id: spaces.id });
  return updated ? { ok: true, id: spaceId } : fail("这个空间不存在了，请刷新页面");
}

export async function renameArea(
  spaceId: string,
  areaId: string,
  rawName: string,
): Promise<AreaResult> {
  const name = cleanName(rawName, AREA_NAME_MAX);
  if (!name) return fail(`名字要在 1 到 ${AREA_NAME_MAX} 个字之间`);
  if (await areaNameTaken(spaceId, name, areaId)) {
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
    const [box] = await tx.select({ sort: areas.sort }).from(areas).where(own(areaId)).limit(1);
    if (!box) return;

    // 盒子里的成员，按平时看到的顺序：自动排的盒子就是排好的那个顺序，所以挪走的东西先后不变
    const members = (target: string, sort: AreaSort) =>
      tx
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.spaceId, spaceId), eq(items.areaId, target)))
        .orderBy(...orderOf(sort));

    const moving = await members(areaId, sortOf(box));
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

      // 排到目标盒子的最后。目标盒子照旧按自己的方式排，这里只动顺序号
      const kept = await members(moveTo, "manual");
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
 * 把一个盒子挪到首页上的第 index 位（从 0 开始）。整理时拖着放到别处用它。
 * 盒子是自动排的时候，先把看到的先后定下来再挪，挪完改成手动排列：看到的顺序加上这一下，就是新的顺序。
 * 挪完之后把所有盒子的顺序号重新排一遍，免得出现两个一样的。
 */
export async function moveArea(
  spaceId: string,
  areaId: string,
  index: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    const seen = await boxSortOf(tx, spaceId);
    if (seen !== "manual") await freezeBoxOrder(tx, spaceId, seen);

    const rows = await tx
      .select({ id: areas.id })
      .from(areas)
      .where(eq(areas.spaceId, spaceId))
      .orderBy(asc(areas.sortOrder), asc(areas.name));
    if (!rows.some((row) => row.id === areaId)) return;

    await writeBoxOrder(tx, spaceId, insertAt(rows.map((row) => row.id), areaId, index));
    if (seen !== "manual") {
      await tx.update(spaces).set({ boxSort: "manual" }).where(eq(spaces.id, spaceId));
    }
  });
}

/**
 * 把一件藏品放进某个盒子的第几位。拖动、“移到…”下拉框都用它。
 * 目标盒子里的顺序会重新排成 0, 1, 2…，中间不留空位。
 * 在自己的盒子里换位置，而这个盒子是自动排的：先把看到的先后定下来，挪完改成手动排列，看到的顺序加上这一下就是新的顺序。
 * 从别的盒子挪进来的不算：它排到这个盒子的最后，盒子照旧按自己的方式排。
 */
export async function placeItem(
  spaceId: string,
  itemId: string,
  { areaId, index }: Placement,
): Promise<void> {
  const [item] = await db
    .select({ id: items.id, areaId: items.areaId })
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
    .limit(1);
  if (!item) throw new Error("要移动的藏品不存在");

  const [target] = await db
    .select({ id: areas.id, sort: areas.sort })
    .from(areas)
    .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
    .limit(1);
  if (!target) throw new Error("目标盒子不存在");

  await db.transaction(async (tx) => {
    const seen = item.areaId === areaId ? sortOf(target) : "manual";
    if (seen !== "manual") await freezeItemOrder(tx, spaceId, areaId, seen);

    // 目标盒子里现在的成员，按位置排好（和界面看到的手动顺序同一套 orderOf）。要移动的藏品如果本来就在里面，先把它拿出来。
    const members = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.spaceId, spaceId), eq(items.areaId, areaId)))
      .orderBy(...orderOf("manual"));
    const others = members.map((row) => row.id).filter((id) => id !== itemId);

    await writePositions(tx, spaceId, areaId, insertAt(others, itemId, index));
    if (seen !== "manual") {
      await tx.update(areas).set({ sort: "manual" }).where(eq(areas.id, areaId));
    }
  });
}

/**
 * 让盒子正好按 order 这个先后（只动属于这个空间的这几个）。
 */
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

/**
 * 把首页的盒子按 sort 排时看到的先后，写进它们自己的顺序号（areas.sortOrder）。
 * 写完之后手动排列的清单就是刚才看到的那一个，再往上挪这一下（见 moveArea）。
 */
async function freezeBoxOrder(tx: DbExecutor, spaceId: string, sort: BoxSort) {
  const rows = await tx
    .select({ id: areas.id })
    .from(areas)
    .where(eq(areas.spaceId, spaceId))
    .orderBy(...boxOrderOf(sort));
  await writeBoxOrder(tx, spaceId, rows.map((row) => row.id));
}

/**
 * 把一个盒子里的藏品按 sort 排时看到的先后，写进它们的位置（items.position）。意思同 freezeBoxOrder。
 */
async function freezeItemOrder(tx: DbExecutor, spaceId: string, areaId: string, sort: AreaSort) {
  const rows = await tx
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.spaceId, spaceId), eq(items.areaId, areaId)))
    .orderBy(...orderOf(sort));
  await writePositions(tx, spaceId, areaId, rows.map((row) => row.id));
}

/**
 * 让盒子里的藏品正好是 order 这一些，并按这个顺序写上位置。
 * 只会动属于这个空间的藏品。
 */
async function writePositions(
  executor: DbExecutor,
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
