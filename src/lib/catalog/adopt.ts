// 目录里新收录了一样东西以后，把各空间自己录的同一样东西归过去。
// 手填保存时系统会先认一认这样东西在不在，认出来了就归到已有的下面（见 items/same-thing.ts 和 items/save.ts）。
// 可是有很多东西是自己先录的，目录里后来才有。这里管的是后半截：目录收录了它以后，把先前自己录的那一份并过来。
// 比法和保存时用的是同一套，只是时间反过来了。
//
// 并过去是这样并的（见 moveWork）：
// - 自己填的版本对得上目录里某一个版本的，用它的藏品改成指向目录的版本，自己填的那个删掉；对不上的留着，只改挂到目录那样东西下。
//   对得上是“条码一样”，或者“自己填了的每一项目录的版本上都有、而且一样”，而且只对得上这一个（见 sameRelease）。
// - 藏品的标题换成目录里那样东西的名字：藏品的展示标题始终是那样东西的名字，以后目录改名也跟得上。
// - 自己录的东西上面填的基本信息不保留，以目录的为准；关联挪到目录那样东西上；并空了的自己录的东西删掉。
//
// 要在事务里调用，和导入是同一次写入。只能在服务器端或脚本里使用；相对路径带着扩展名，脚本要用 node 直接加载这个文件。

import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import {
  editions,
  items,
  media,
  works,
  workRelations,
  type Media,
} from "../../db/schema.ts";
import type * as schema from "../../db/schema.ts";
import { BUILT_IN, BUILT_IN_TEMPLATE_IDS, type BuiltInTemplateId } from "../templates/registry.ts";
import {
  chunkSpellings,
  sameRelease,
  sameThing,
  titleChunks,
  type ThingLike,
} from "../items/same-thing.ts";

type Db = PostgresJsDatabase<typeof schema>;
type Tx = PostgresJsTransaction<
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

/** 事务提交之后要删掉的图片文件的记录：换成目录版本的自己填的版本带着封面。 */
type Doomed = Pick<Media, "id" | "originalKey" | "mediumKey" | "thumbKey">;

export interface Adopted {
  // 并过去的自己录的东西有几样
  works: number;
  // 换成了目录里版本的藏品有几件
  items: number;
  // 要删的封面文件。记录已经在事务里删掉了，文件要等提交之后再删（见 store.ts 的 removeFiles）
  doomed: Doomed[];
}

/** 还什么都没并。 */
export const nothingAdopted = (): Adopted => ({ works: 0, items: 0, doomed: [] });

/** 一件作品上认亲要用的几项。 */
interface WorkRow {
  id: string;
  title: string;
  templateId: string;
  attributes: Record<string, unknown>;
  chineseName: string | null;
  aliases: string[];
}

const workRow = {
  id: works.id,
  title: works.title,
  templateId: works.templateId,
  attributes: works.attributes,
  chineseName: works.chineseName,
  aliases: works.aliases,
} as const;

/** 作品的中文名和别名拼成一串，按它模糊找用。和 items/queries.ts 的 aliasText 一样：这两列上没有索引，整张表扫。 */
const aliasText = () =>
  sql`concat_ws(' ', ${works.chineseName}, array_to_string(${works.aliases}, ' '))`;

// 认亲用的那样东西：标题、基本信息，加上别的叫法（中文名和别名）。
// 别的叫法只在目录里的作品上有用：手填的是中文的游戏名，目录里的作品记的是英文原名，靠它才认得出来
const thingOf = (work: WorkRow): ThingLike => ({
  title: work.title,
  attributes: work.attributes ?? {},
  names: [work.chineseName, ...(work.aliases ?? [])].filter(
    (name): name is string => typeof name === "string" && name !== "",
  ),
});

// 自带的三个模板的规矩。别的模板（自己建的）目录里没有，认不了亲
const builtIn = (templateId: string) => BUILT_IN[templateId as BuiltInTemplateId];

const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

/**
 * 按一个名字粗筛：名字拆成一段一段，每一段都要在标题里出现（标点写法不一样的也找得到）；
 * 太短、拆不出一段的（“三体”）按整个名字找。只是粗筛，到底是不是同一样东西看 sameThing。
 */
const titled = (name: string): SQL | undefined => {
  const chunks = titleChunks(name);
  return chunks.length > 0
    ? and(
        ...chunks.map((chunk) =>
          or(
            ...chunkSpellings(chunk).map((spelling) =>
              ilike(works.title, `%${escapeLike(spelling)}%`),
            ),
          ),
        ),
      )
    : ilike(works.title, escapeLike(name));
};

/** 目录里这样东西（公共目录里的作品）名下，各空间自己录的同一样东西。 */
async function ownTwins(tx: Tx, work: WorkRow): Promise<WorkRow[]> {
  const template = builtIn(work.templateId);
  if (!template) return [];
  const rows = await tx
    .select(workRow)
    .from(works)
    .where(
      and(
        isNotNull(works.ownerSpaceId),
        eq(works.templateId, work.templateId),
        // 填的名字是它的中文名、别名的也算
        or(...[work.title, ...(thingOf(work).names ?? [])].map(titled)),
      ),
    );
  const thing = thingOf(work);
  return rows.filter((row) => sameThing(template, thingOf(row), thing));
}

/** 目录里和自己录的这样东西是同一样东西的作品。热度高的在前，取第一个。 */
async function catalogTwin(tx: Tx, own: WorkRow): Promise<WorkRow | null> {
  const template = builtIn(own.templateId);
  if (!template) return null;
  const rows = await tx
    .select(workRow)
    .from(works)
    .where(
      and(
        isNull(works.ownerSpaceId),
        eq(works.templateId, own.templateId),
        or(titled(own.title), ilike(aliasText(), `%${escapeLike(own.title)}%`)),
      ),
    )
    .orderBy(desc(works.popularity), asc(works.createdAt), asc(works.id));
  const mine = thingOf(own);
  return rows.find((row) => sameThing(template, mine, thingOf(row))) ?? null;
}

/**
 * 把一样自己录的东西并到目录里那样东西下。规矩见文件开头；这里只管做，改了多少记在 result 上。
 */
async function moveWork(tx: Tx, own: WorkRow, workId: string, result: Adopted): Promise<void> {
  const [target] = await tx
    .select({ title: works.title })
    .from(works)
    .where(eq(works.id, workId))
    .limit(1);
  if (!target) return;

  // 目录里那样东西名下的版本：自己填的要和它们对
  const catalogEditions = await tx
    .select({ id: editions.id, attributes: editions.attributes })
    .from(editions)
    .where(and(eq(editions.workId, workId), isNull(editions.ownerSpaceId)));
  const ownEditions = await tx
    .select({ id: editions.id, attributes: editions.attributes })
    .from(editions)
    .where(eq(editions.workId, own.id));

  for (const edition of ownEditions) {
    const matches = catalogEditions.filter((candidate) =>
      sameRelease(edition.attributes ?? {}, candidate.attributes ?? {}),
    );
    if (matches.length !== 1) {
      // 对不上，或者分不清是哪一个：留着，只改挂到目录那样东西下，还是自己填的版本
      await tx.update(editions).set({ workId }).where(eq(editions.id, edition.id));
      continue;
    }
    // 恰好对得上一个：用它的藏品改成指向目录的版本，自己填的那个删掉，它带着的封面也删
    const [using] = await tx
      .select({ total: count() })
      .from(items)
      .where(eq(items.editionId, edition.id));
    await tx.update(items).set({ editionId: matches[0].id }).where(eq(items.editionId, edition.id));
    result.items += using?.total ?? 0;
    result.doomed.push(
      ...(await tx
        .select({
          id: media.id,
          originalKey: media.originalKey,
          mediumKey: media.mediumKey,
          thumbKey: media.thumbKey,
        })
        .from(media)
        .where(eq(media.editionId, edition.id))),
    );
    await tx.delete(editions).where(eq(editions.id, edition.id));
  }

  // 关联挪过去：它指向别人的、别人指向它的。目录那样东西已经有同样一条的不记，指向自己的丢掉
  const pointing = or(eq(workRelations.fromWorkId, own.id), eq(workRelations.toWorkId, own.id));
  const relations = await tx.select().from(workRelations).where(pointing);
  if (relations.length > 0) {
    await tx.delete(workRelations).where(pointing);
    const moved = relations.flatMap(({ fromWorkId, toWorkId, type }) =>
      fromWorkId === own.id && toWorkId === own.id
        ? []
        : [{ fromWorkId: fromWorkId === own.id ? workId : fromWorkId, toWorkId: toWorkId === own.id ? workId : toWorkId, type }],
    );
    if (moved.length > 0) await tx.insert(workRelations).values(moved).onConflictDoNothing();
  }

  // 并空了的自己录的东西删掉。藏品指着的是版本，不受影响
  await tx.delete(works).where(eq(works.id, own.id));

  // 藏品的标题换成目录里那样东西的名字。挪过来的、换成目录版本的都在它名下了
  await tx.execute(
    sql`update items set title = ${target.title}
        where title <> ${target.title}
          and edition_id in (select id from editions where work_id = ${workId})`,
  );
}

/**
 * 目录里这样东西刚收录进来（或者它名下又进了一个版本）：把各空间自己录的同一样东西并过来。
 * 只认公共目录里的作品：自己录的东西之间不在这儿认亲。在导入的那个事务里调用。
 */
export async function adoptOwnThings(tx: Tx, workId: string): Promise<Adopted> {
  const result = nothingAdopted();
  const [work] = await tx
    .select({ ...workRow, ownerId: works.ownerSpaceId })
    .from(works)
    .where(eq(works.id, workId))
    .limit(1);
  if (!work || work.ownerId !== null) return result;
  for (const own of await ownTwins(tx, work)) {
    await moveWork(tx, own, workId, result);
    result.works += 1;
  }
  return result;
}

/** 自己录的、目录里其实已经有同一样东西的作品（按自带的模板记的才算）。只读。 */
export async function listLeftovers(db: Db): Promise<{ own: WorkRow; twin: WorkRow }[]> {
  return db.transaction(async (tx) => {
    const own = await tx
      .select(workRow)
      .from(works)
      .where(and(isNotNull(works.ownerSpaceId), inArray(works.templateId, [...BUILT_IN_TEMPLATE_IDS])));
    const found: { own: WorkRow; twin: WorkRow }[] = [];
    for (const work of own) {
      const twin = await catalogTwin(tx, work);
      if (twin) found.push({ own: work, twin });
    }
    return found;
  });
}

/**
 * 把 listLeftovers 列出来的都并过去。一次事务：要么全并，要么一样都不动。
 * 导入时已经顺手并过新收录的（见 adoptOwnThings），这里是收以前攒下的。交回改了多少、要删的文件。
 */
export async function adoptLeftovers(db: Db): Promise<Adopted> {
  const leftovers = await listLeftovers(db);
  return db.transaction(async (tx) => {
    const result = nothingAdopted();
    for (const { own, twin } of leftovers) {
      await moveWork(tx, own, twin.id, result);
      result.works += 1;
    }
    return result;
  });
}
