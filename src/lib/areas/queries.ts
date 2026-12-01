// 展示区：首页上的一个个陈列区。只能在服务器端使用。
import "server-only";
import { and, asc, desc, eq, inArray, isNull, max, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { areas, editions, items, works, type Area } from "@/db/schema";
import { findCategory } from "@/lib/categories/queries";
import { cardColumns, sortItems, toCard, type CardRow } from "@/lib/items/queries";
import { TemplateSet } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";
import type { ItemCard, SortKey } from "@/lib/items/types";
import { insertAt, isAreaSort, type AreaSort } from "./order";

export const AREA_NAME_MAX = 40;

export type AreaResult = { ok: true; id: string } | { ok: false; error: string };

const fail = (error: string): AreaResult => ({ ok: false, error });

export type AreaOption = Pick<Area, "id" | "name" | "sort">;

/** 展示区的清单，按在首页上的先后顺序。 */
export async function listAreas(spaceId: string): Promise<AreaOption[]> {
  return db
    .select({ id: areas.id, name: areas.name, sort: areas.sort })
    .from(areas)
    .where(eq(areas.spaceId, spaceId))
    .orderBy(asc(areas.sortOrder), asc(areas.name));
}

export interface AreaView {
  id: string;
  name: string;
  sort: AreaSort;
  items: ItemCard[];
}

export interface DisplayBoardData {
  areas: AreaView[];
  // 还没放进任何展示区的藏品
  unassigned: ItemCard[];
  total: number;
}

type PlacedRow = CardRow & { areaId: string | null };

/**
 * 首页分区显示要的全部数据：每个展示区和它里面的卡片，以及还没归类的卡片（按排序方式）。
 * 区里的卡片按区自己定的方式排：手动排列的按拖出来的位置，其余的和搜索结果用同一套排序。
 */
export async function getDisplayBoard(
  spaceId: string,
  sort: SortKey,
): Promise<DisplayBoardData> {
  const areaRows = await listAreas(spaceId);
  // 卡片上的角标和副标题要按模板算
  const templates = new TemplateSet(await listTemplates(spaceId));

  // 卡片要带上版本和作品的信息，所以查询都要连上这两张表。没归类的卡片 areaId 自然是空的
  const query = () =>
    db
      .select({ ...cardColumns, areaId: items.areaId })
      .from(items)
      .leftJoin(editions, eq(items.editionId, editions.id))
      .leftJoin(works, eq(editions.workId, works.id));
  // 放进了给定那几个区的卡片。一个区都没有就不用查了
  const placedIn = (ids: string[], order: SQL[]) =>
    ids.length === 0
      ? Promise.resolve([] as PlacedRow[])
      : query()
          .where(and(eq(items.spaceId, spaceId), inArray(items.areaId, ids)))
          .orderBy(...order);

  // 库里记的排序方式认不出来时（比如以后改了取值），当手动排列
  const sortOf = (area: AreaOption): AreaSort =>
    isAreaSort(area.sort) ? area.sort : "manual";
  // 同一种排序的区一次查出来
  const manualIds = areaRows.flatMap((area) => (sortOf(area) === "manual" ? [area.id] : []));
  const bySort = (["recent", "acquired", "title"] as const).map((key) => ({
    key,
    ids: areaRows.flatMap((area) => (sortOf(area) === key ? [area.id] : [])),
  }));

  const [unassignedRows, manualRows, ...sortedRows] = await Promise.all([
    query()
      .where(and(eq(items.spaceId, spaceId), isNull(items.areaId)))
      .orderBy(...sortItems(sort)),
    placedIn(manualIds, [asc(items.position), desc(items.createdAt)]),
    ...bySort.map(({ key, ids }) => placedIn(ids, sortItems(key))),
  ]);

  const byArea = new Map<string, ItemCard[]>(areaRows.map((area) => [area.id, []]));
  for (const row of [...manualRows, ...sortedRows.flat()]) {
    const list = row.areaId ? byArea.get(row.areaId) : undefined;
    list?.push(toCard(row, templates));
  }

  const sections = areaRows.map((area) => ({
    id: area.id,
    name: area.name,
    sort: sortOf(area),
    items: byArea.get(area.id) ?? [],
  }));
  const unassigned = unassignedRows.map((row) => toCard(row, templates));

  return {
    areas: sections,
    unassigned,
    total:
      sections.reduce((sum, section) => sum + section.items.length, 0) +
      unassigned.length,
  };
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
 * 新建展示区，放在所有展示区的最后。
 * 可以选择把未归类里某个类别的藏品一次性放进去，方便一开始建“唱片区”“游戏区”这样的区。
 */
export async function createArea(
  spaceId: string,
  rawName: string,
  { fillWithCategory }: { fillWithCategory?: string } = {},
): Promise<AreaResult> {
  const name = cleanName(rawName);
  if (!name) return fail(`名字要在 1 到 ${AREA_NAME_MAX} 个字之间`);
  if (await nameTaken(spaceId, name)) {
    return fail("已经有一个叫这个名字的展示区了");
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

/** 把一个展示区里的藏品改成按某种方式排。 */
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
  return updated ? { ok: true, id: areaId } : fail("这个展示区不存在了，请刷新页面");
}

export async function renameArea(
  spaceId: string,
  areaId: string,
  rawName: string,
): Promise<AreaResult> {
  const name = cleanName(rawName);
  if (!name) return fail(`名字要在 1 到 ${AREA_NAME_MAX} 个字之间`);
  if (await nameTaken(spaceId, name, areaId)) {
    return fail("已经有一个叫这个名字的展示区了");
  }

  const [updated] = await db
    .update(areas)
    .set({ name })
    .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
    .returning({ id: areas.id });
  if (!updated) return fail("这个展示区不存在了，请刷新页面");

  return { ok: true, id: areaId };
}

/** 删除展示区。里面的藏品不会被删，会自动回到未归类。 */
export async function deleteArea(spaceId: string, areaId: string): Promise<void> {
  await db.delete(areas).where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)));
}

/**
 * 把一个展示区往上或者往下挪一位。
 * 挪完之后把所有展示区的顺序号重新排一遍，免得出现两个一样的。
 */
export async function moveArea(
  spaceId: string,
  areaId: string,
  direction: -1 | 1,
): Promise<void> {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: areas.id })
      .from(areas)
      .where(eq(areas.spaceId, spaceId))
      .orderBy(asc(areas.sortOrder), asc(areas.name));
    const from = rows.findIndex((row) => row.id === areaId);
    // 已经在最前或者最后了，不用动
    if (from < 0 || from + direction < 0 || from + direction >= rows.length) return;

    const order = insertAt(
      rows.map((row) => row.id),
      areaId,
      from + direction,
    );
    for (const [index, id] of order.entries()) {
      await tx.update(areas).set({ sortOrder: index }).where(eq(areas.id, id));
    }
  });
}

export interface Placement {
  // 放进哪个展示区。null 表示移出展示区，回到未归类。
  areaId: string | null;
  // 放在那个区的第几位，从 0 开始。回到未归类时不用管。
  index: number;
}

/**
 * 把一件藏品放进某个展示区的第几位。拖动、“移到…”下拉框都用它。
 * 目标展示区里的顺序会重新排成 0, 1, 2…，中间不留空位。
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

  // 回到未归类
  if (!areaId) {
    if (item.areaId) {
      await db.update(items).set({ areaId: null }).where(eq(items.id, itemId));
    }
    return;
  }

  const [target] = await db
    .select({ id: areas.id })
    .from(areas)
    .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
    .limit(1);
  if (!target) throw new Error("目标展示区不存在");

  await db.transaction(async (tx) => {
    // 目标区里现在的成员，按位置排好。要移动的藏品如果本来就在里面，先把它拿出来。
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
 * 让展示区里的藏品正好是 order 这一些，并按这个顺序写上位置。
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
