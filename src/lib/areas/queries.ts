// 盒子：首页上的一个个盒子，里面放着藏品。只能在服务器端使用。
// 表、列和函数的名字里还是 area（以前叫“展示区”），界面上一律叫盒子。
import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, lt, max, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { areas, editions, items, works, type Area } from "@/db/schema";
import { findCategory } from "@/lib/categories/queries";
import { cardColumns, sortItems, toCard, type CardRow } from "@/lib/items/queries";
import { BOX_ID } from "./links";
import { TemplateSet } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";
import type { ItemCard, SortKey } from "@/lib/items/types";
import { insertAt, isAreaSort, type AreaSort } from "./order";

export const AREA_NAME_MAX = 40;

export type AreaResult = { ok: true; id: string } | { ok: false; error: string };

const fail = (error: string): AreaResult => ({ ok: false, error });

export type AreaOption = Pick<Area, "id" | "name" | "sort">;

/** 盒子的清单，按在首页上的先后顺序。 */
export async function listAreas(spaceId: string): Promise<AreaOption[]> {
  return db
    .select({ id: areas.id, name: areas.name, sort: areas.sort })
    .from(areas)
    .where(eq(areas.spaceId, spaceId))
    .orderBy(asc(areas.sortOrder), asc(areas.name));
}

// 首页的盒子卡片上，每个盒子露出排在最前面的几件
export const BOX_PREVIEW_COUNT = 3;

/** 首页上的一张盒子卡片要的：名字、件数，和露出来的那几件。 */
export interface BoxSummary {
  id: string;
  name: string;
  sort: AreaSort;
  count: number;
  preview: ItemCard[];
}

export interface BoxesOverview {
  boxes: BoxSummary[];
  // 还没放进任何盒子的藏品：几件，和露出来的那几件
  unassigned: { count: number; preview: ItemCard[] };
  total: number;
}

/** 一个盒子和它里面全部的卡片。 */
export interface BoxView {
  id: string;
  name: string;
  sort: AreaSort;
  items: ItemCard[];
}

type PlacedRow = CardRow & { areaId: string | null };

// 卡片要带上版本和作品的信息，所以查询都要连上这两张表
const cardQuery = () =>
  db
    .select({ ...cardColumns, areaId: items.areaId })
    .from(items)
    .leftJoin(editions, eq(items.editionId, editions.id))
    .leftJoin(works, eq(editions.workId, works.id));

// 库里记的排序方式认不出来时（比如以后改了取值），当手动排列
const sortOf = (area: AreaOption): AreaSort => (isAreaSort(area.sort) ? area.sort : "manual");

/** 盒子里的卡片按什么排：手动排列的按拖出来的位置，其余的和搜索结果用同一套排序。 */
const orderOf = (sort: AreaSort): SQL[] =>
  sort === "manual" ? [asc(items.position), desc(items.createdAt)] : sortItems(sort);

/**
 * 这几个盒子里各自排在最前面的几件。
 * 先给每个盒子里的藏品各编一遍号（窗口函数），只留前几个，所以盒子再大也只读那几行出来。
 */
async function previewsIn(
  spaceId: string,
  ids: string[],
  order: SQL[],
): Promise<PlacedRow[]> {
  if (ids.length === 0) return [];
  const ranked = db
    .select({
      id: items.id,
      rank: sql<number>`row_number() over (partition by ${items.areaId} order by ${sql.join(order, sql`, `)})`.as(
        "rank",
      ),
    })
    .from(items)
    .where(and(eq(items.spaceId, spaceId), inArray(items.areaId, ids)))
    .as("ranked");

  return db
    .select({ ...cardColumns, areaId: items.areaId })
    .from(items)
    .leftJoin(editions, eq(items.editionId, editions.id))
    .leftJoin(works, eq(editions.workId, works.id))
    .innerJoin(ranked, eq(ranked.id, items.id))
    .where(lt(ranked.rank, BOX_PREVIEW_COUNT + 1))
    .orderBy(asc(items.areaId), asc(ranked.rank));
}

/**
 * 首页要的全部数据：每个盒子的件数和露出来的那几件，还有没放进任何盒子的藏品。
 * 盒子里的卡片按盒子自己定的方式排。首页上只露出几件，所以不把所有的卡片都读出来；
 * 点开一个盒子时再用 getBox 读那个盒子的。
 */
export async function listBoxesOverview(
  spaceId: string,
  sort: SortKey,
): Promise<BoxesOverview> {
  const areaRows = await listAreas(spaceId);
  // 卡片上的角标和副标题要按模板算
  const templates = new TemplateSet(await listTemplates(spaceId));

  // 同一种排序的盒子一次查出来
  const manualIds = areaRows.flatMap((area) => (sortOf(area) === "manual" ? [area.id] : []));
  const bySort = (["recent", "acquired", "title"] as const).map((key) => ({
    key,
    ids: areaRows.flatMap((area) => (sortOf(area) === key ? [area.id] : [])),
  }));

  const [countRows, previewGroups, unassignedRows] = await Promise.all([
    db
      .select({ areaId: items.areaId, total: count() })
      .from(items)
      .where(eq(items.spaceId, spaceId))
      .groupBy(items.areaId),
    Promise.all([
      previewsIn(spaceId, manualIds, orderOf("manual")),
      ...bySort.map(({ key, ids }) => previewsIn(spaceId, ids, orderOf(key))),
    ]),
    // 未装盒的跟着顶上“排序”走
    cardQuery()
      .where(and(eq(items.spaceId, spaceId), isNull(items.areaId)))
      .orderBy(...sortItems(sort))
      .limit(BOX_PREVIEW_COUNT),
  ]);

  const previews = new Map<string, ItemCard[]>(areaRows.map((area) => [area.id, []]));
  for (const row of previewGroups.flat()) {
    const list = row.areaId ? previews.get(row.areaId) : undefined;
    list?.push(toCard(row, templates));
  }
  const totals = new Map<string | null, number>(countRows.map((row) => [row.areaId, row.total]));

  const boxes = areaRows.map((area) => ({
    id: area.id,
    name: area.name,
    sort: sortOf(area),
    count: totals.get(area.id) ?? 0,
    preview: previews.get(area.id) ?? [],
  }));
  const unassigned = {
    count: totals.get(null) ?? 0,
    preview: unassignedRows.map((row) => toCard(row, templates)),
  };

  return {
    boxes,
    unassigned,
    total: boxes.reduce((sum, box) => sum + box.count, 0) + unassigned.count,
  };
}

/**
 * 一个盒子和它里面全部的卡片，按盒子自己定的方式排。
 * 找不到或者不属于这个空间时返回 null。
 */
export async function getBox(spaceId: string, boxId: string): Promise<BoxView | null> {
  const [box] = await db
    .select({ id: areas.id, name: areas.name, sort: areas.sort })
    .from(areas)
    .where(and(eq(areas.id, boxId), eq(areas.spaceId, spaceId)))
    .limit(1);
  if (!box) return null;

  const sort = sortOf(box);
  const [rows, templates] = await Promise.all([
    cardQuery()
      .where(and(eq(items.spaceId, spaceId), eq(items.areaId, boxId)))
      .orderBy(...orderOf(sort)),
    listTemplates(spaceId),
  ]);
  const set = new TemplateSet(templates);

  return {
    id: box.id,
    name: box.name,
    sort,
    items: rows.map((row) => toCard(row, set)),
  };
}

/** 还没放进任何盒子的藏品，按顶上“排序”选的方式排。它没有自己的顺序。 */
export async function getUnassigned(spaceId: string, sort: SortKey): Promise<ItemCard[]> {
  const [rows, templates] = await Promise.all([
    cardQuery()
      .where(and(eq(items.spaceId, spaceId), isNull(items.areaId)))
      .orderBy(...sortItems(sort)),
    listTemplates(spaceId),
  ]);
  const set = new TemplateSet(templates);
  return rows.map((row) => toCard(row, set));
}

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
 * 录入的三个页面（添加页、扫码页、表单）网址上带着的盒子：要是个编号的样子，而且是这个空间里的盒子才认。
 * 认不出时返回 null，调用方让用户回首页去挑一个盒子。
 */
export async function requireEntryBox(
  spaceId: string,
  value: string | string[] | undefined,
): Promise<AreaOption | null> {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id || !BOX_ID.test(id)) return null;
  return (await listAreas(spaceId)).find((area) => area.id === id) ?? null;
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
