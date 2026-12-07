// 导入脚本里的解析规则改了以后，把公共目录里的资料按新的规则重算一遍。不访问任何网站，只用库里存着的原始资料
// （external_ids.raw），所以什么时候跑都行，也不会被豆瓣拦。
//
//   唱片：按当初从豆瓣读到的资料重新算流派和说明，补上版本层的形态、媒体格式、版本名、发行日期、厂牌、条形码；
//         同一张专辑分在几个作品下的并到一起（规则见 src/lib/catalog/music-albums.ts），
//         作品的艺术家、专辑类型、首发年份、流派、别名按名下的版本重算
//   书：装帧归到模板里的几种装帧上；作品的作者按名下评价人数最多的那个版本重算（见 src/lib/catalog/book-works.ts）；
//       书名一样、作者是同一个人的作品并到一起（作者也看名下各个版本自己的：读过条目页的版本，原始资料里记着）
// 游戏不在这儿：它们的资料在 LaunchBox 的数据包里，用 npm run catalog:games -- --refresh 重套。
//
// 用法：
//   npm run catalog:rebuild                       只看会改什么，什么都不动
//   npm run catalog:rebuild -- --apply            写进库里（要么全写进去，要么一条都不写）
//   加 --no-merge：先不并（一张专辑分在几个作品下的、同一本书分成的几个作品都不动），只重算资料。
//   资料还没读全的时候用：并过一回、以后又读到新的专辑编号，还得再并一回
// 可以重复运行：套过一遍以后再跑，什么都不会变。
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { editions, externalIds, works } from "../src/db/schema.ts";
import { albumType, releaseInfo, type AlbumWork } from "../src/lib/catalog/music-albums.ts";
import { bookAuthorOf, type BookEditionAuthor } from "../src/lib/catalog/book-works.ts";
import {
  describeChange,
  groupBooks,
  planBinding,
  planMusic,
  type BindingPlan,
  type BookMerge,
  type BookWork,
  type FieldChange,
  type MusicPlan,
  type MusicState,
} from "../src/lib/catalog/rebuild.ts";
import { openDb } from "./lib/cli.mts";
import type { Db } from "./lib/import-works.mts";
import { refreshBookAuthor } from "../src/lib/catalog/store/books.ts";
import { sameData } from "../src/lib/catalog/store/lookup.ts";
import {
  planAlbums,
  type AlbumEdition,
  type AlbumGroupPlan,
  type AlbumPlan,
  type AlbumWorkState,
} from "../src/lib/catalog/music-album-plan.ts";

const USAGE =
  "用法：npm run catalog:rebuild [-- --apply] [-- --no-merge]     不带 --apply 是只看会改什么，什么都不动；--no-merge 是先不并、只重算资料";
const apply = process.argv.includes("--apply");
// 先不并：要挪版本的这次都不动，只重算资料。并着的那些作品等版本挪过来一块儿重算，资料才准
const merge = !process.argv.includes("--no-merge");
// 不认识的参数多半是写错了，别让人以为跑过了
if (process.argv.slice(2).some((arg) => arg !== "--apply" && arg !== "--no-merge")) {
  console.error(USAGE);
  process.exit(1);
}

// 一条语句里的参数不能太多，分批写（同 catalog-aliases.mts）
const BATCH = 5000;
// 报改动时最多列这么多条
const SAMPLES = 15;

const count = (n: number) => n.toLocaleString("zh-CN");

// ---------- 读 ----------

/** 目录里每个唱片的版本（一个豆瓣条目）现在存着的资料，连同它挂在哪个作品下、那个作品的标题。只看公共目录里的版本。 */
async function loadMusic(db: Db): Promise<MusicState[]> {
  return db
    .select({
      editionId: editions.id,
      workId: works.id,
      workTitle: works.title,
      rowId: externalIds.id,
      subjectId: externalIds.externalId,
      raw: externalIds.raw,
      attributes: editions.attributes,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .innerJoin(works, eq(editions.workId, works.id))
    .where(
      and(
        eq(externalIds.source, "douban-music"),
        isNull(works.ownerSpaceId),
        isNull(editions.ownerSpaceId),
      ),
    );
}

// drizzle 在 from 里只有一张表时不给列写表名，子查询里引用外面的作品编号要把表名写全（见 loadBookWorks）
const outerWork = sql.raw('"works"."id"');
const itemsOf = sql<number>`(select count(*) from "items" join "editions" on "editions"."id" = "items"."edition_id" where "editions"."work_id" = ${outerWork})::int`;

/** 公共目录里的唱片作品：归专辑时要比的几项，连同名下有几件藏品。 */
async function loadAlbumWorks(db: Db): Promise<(AlbumWorkState & { items: number })[]> {
  const rows = await db
    .select({
      id: works.id,
      title: works.title,
      attributes: works.attributes,
      popularity: works.popularity,
      albumId: sql<string | null>`(
        select ${externalIds.externalId} from ${externalIds}
        where ${externalIds.workId} = ${outerWork} and ${externalIds.source} = 'douban-album'
        limit 1
      )`,
      chineseName: works.chineseName,
      aliases: works.aliases,
      checkedAt: works.aliasesCheckedAt,
      items: itemsOf,
    })
    .from(works)
    .where(and(isNull(works.ownerSpaceId), eq(works.templateId, "music")));
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    attributes: row.attributes,
    popularity: row.popularity,
    albumId: row.albumId,
    chineseName: row.chineseName ?? null,
    aliases: row.aliases ?? [],
    checked: row.checkedAt !== null,
    items: row.items,
  }));
}

/** 公共目录里书的版本，连同它属于哪本书。只看公共目录里的版本。 */
async function loadBookEditions(
  db: Db,
): Promise<{ editionId: string; title: string; attributes: Record<string, unknown> }[]> {
  const rows = await db
    .select({ id: editions.id, title: works.title, attributes: editions.attributes })
    .from(editions)
    .innerJoin(works, eq(editions.workId, works.id))
    .where(
      and(
        isNull(works.ownerSpaceId),
        eq(works.templateId, "book"),
        isNull(editions.ownerSpaceId),
      ),
    );
  return rows.map((row) => ({ editionId: row.id, title: row.title, attributes: row.attributes }));
}

/** 公共目录里书的作品：并到一起、重算作者时用得着的几项，和名下有几件藏品。 */
async function loadBookWorks(db: Db): Promise<(BookWork & { items: number; editionFacts: BookEditionAuthor[] })[]> {
  // 名下各个公共版本自己的作者和评价人数：读过条目页的版本，原始资料里才有。写全表名，不给 drizzle 机会把它省掉（同 loadAlbumWorks）
  const editionFacts = sql<BookEditionAuthor[]>`(select coalesce(json_agg(json_build_object(
      'subjectId', x.external_id,
      'author', x.raw ->> 'author',
      'votes', case when jsonb_typeof(x.raw -> 'votes') in ('number', 'numeric') then (x.raw ->> 'votes')::int end)), '[]'::json)
    from external_ids x join editions e on e.id = x.edition_id
    where x.source = 'douban' and e.owner_space_id is null and e.work_id = "works"."id")`;
  const rows = await db
    .select({
      id: works.id,
      title: works.title,
      author: sql<string | null>`${works.attributes} ->> 'author'`,
      editionFacts,
      popularity: works.popularity,
      createdAt: works.createdAt,
      editions: sql<number>`(select count(*) from "editions" where "editions"."work_id" = ${outerWork})::int`,
      items: itemsOf,
    })
    .from(works)
    .where(and(isNull(works.ownerSpaceId), eq(works.templateId, "book")));
  return rows.map((row) => ({
    ...row,
    // 归书的时候只知道各版本的作者就够
    editionAuthors: row.editionFacts.flatMap((fact) => (fact.author ? [fact.author] : [])),
  }));
}

/** 书的作品上，作者的写法和按名下的版本算出来的不一样的：换成算出来的那个。 */
interface AuthorPlan {
  workId: string;
  title: string;
  before: string | null;
  after: string;
}

// ---------- 写 ----------

/** 版本的资料整份换掉，只动公共目录里的版本。 */
async function writeEditions(
  tx: Db,
  rows: { id: string; attributes: Record<string, unknown> }[],
): Promise<void> {
  for (let start = 0; start < rows.length; start += BATCH) {
    await tx.execute(
      sql`update editions set attributes = v.attributes
          from jsonb_to_recordset(${JSON.stringify(rows.slice(start, start + BATCH))}::jsonb)
            as v(id uuid, attributes jsonb)
          where editions.id = v.id and editions.owner_space_id is null`,
    );
  }
}

/**
 * 一张专辑归好以后的作品写进去：留下的那个改资料，要新建的建一个。交回作品的编号。
 * 别名是按名下的版本的标题、条目页上的又名算出来的（见 albumNames），跟着重算；人工核对过的不动。
 * 唱片不挑中文名，中文名一直是空的（以前按老规矩记成中文名的，并到别名里）。
 */
async function writeAlbumWork(
  tx: Db,
  group: AlbumGroupPlan,
  state: AlbumWorkState | undefined,
): Promise<string> {
  const names = { chineseName: group.work.chineseName, aliases: group.work.aliases };
  if (group.workId === null) {
    const [created] = await tx
      .insert(works)
      .values({
        title: group.work.title,
        templateId: "music",
        attributes: group.work.attributes,
        popularity: group.work.popularity,
        ...names,
      })
      .returning({ id: works.id });
    // 作品不存封面：界面上给它显示的图取它最早的那个有封面的版本，版本已经都在了
    return created.id;
  }
  await tx
    .update(works)
    .set({
      title: group.work.title,
      attributes: group.work.attributes,
      popularity: group.work.popularity,
      ...(state !== undefined && !state.checked ? names : {}),
    })
    .where(eq(works.id, group.workId));
  return group.workId;
}

/** 藏品指着的是版本，版本挪了它就跟着到了另一个作品下；它的展示标题等于作品标题，一起换。 */
async function retitleItems(tx: Db, workId: string, title: string): Promise<void> {
  await tx.execute(
    sql`update items set title = ${title}
        where title <> ${title}
          and edition_id in (select id from editions where work_id = ${workId})`,
  );
}

/** 把算出来的改动写进库。一个事务：要么全写进去，要么一条都不写。 */
async function writeAll(
  db: Db,
  music: MusicPlan[],
  albums: AlbumPlan,
  albumWorks: readonly AlbumWorkState[],
  bindings: BindingPlan[],
  merges: BookMerge[],
  authors: AuthorPlan[],
): Promise<void> {
  await db.transaction(async (tx) => {
    // 唱片的版本层和原始资料
    await writeEditions(
      tx,
      music.map((plan) => ({ id: plan.editionId, attributes: plan.next.attributes })),
    );
    const rawRows = music.map((plan) => ({ id: plan.rowId, raw: plan.next.raw }));
    for (let start = 0; start < rawRows.length; start += BATCH) {
      await tx.execute(
        sql`update external_ids set raw = v.raw
            from jsonb_to_recordset(${JSON.stringify(rawRows.slice(start, start + BATCH))}::jsonb)
              as v(id uuid, raw jsonb)
            where external_ids.id = v.id`,
      );
    }

    // 同一张专辑并到一起：先定下每组留的是哪个作品（要新建的先建）
    const workIds = new Map<AlbumGroupPlan, string>();
    const states = new Map(albumWorks.map((work) => [work.id, work]));
    for (const group of albums.groups) {
      workIds.set(group, await writeAlbumWork(tx, group, states.get(group.workId ?? "")));
    }
    for (const group of albums.groups) {
      const workId = workIds.get(group)!;
      if (group.moves.length > 0) {
        await tx
          .update(editions)
          .set({ workId })
          .where(inArray(editions.id, group.moves.map((move) => move.editionId)));
      }
      await retitleItems(tx, workId, group.work.title);
      // 腾空的作品删掉（外部编号跟着级联删掉）。它的别名是按版本的标题、又名算出来的，版本挪到留下的
      // 那个作品下以后那边已经重算了，不用带过去。别人自己在这个作品下录的版本还在时留着
      for (const removed of group.emptied) {
        await tx.execute(
          sql`delete from ${works} where ${works.id} = ${removed}
              and not exists (select 1 from ${editions} where ${editions.workId} = ${works.id})`,
        );
      }
    }
    // 豆瓣的专辑编号记到作品上。放在删腾空的作品之后：同一个编号只能记在一个作品上，并掉的那个作品删了才记得进来
    for (const group of albums.groups) {
      if (!group.work.albumId) continue;
      await tx
        .insert(externalIds)
        .values({
          source: "douban-album",
          externalId: group.work.albumId,
          workId: workIds.get(group)!,
          raw: {},
        })
        .onConflictDoNothing();
    }

    // 书的装帧
    await writeEditions(
      tx,
      bindings.map((plan) => ({ id: plan.editionId, attributes: plan.attributes })),
    );
    // 同一本书并到一起：版本挪到留下的作品下。藏品指着的是版本，跟着走，标题换成留下的那个作品的；
    // 热度取几个里最大的；腾空的作品删掉（外部编号跟着级联删掉）。
    // 书的作品上没有中文名和别名，没有什么要挪的
    for (const merge of merges) {
      const removed = merge.removed.map((work) => work.id);
      await tx
        .update(editions)
        .set({ workId: merge.keep.id })
        .where(inArray(editions.workId, removed));
      await retitleItems(tx, merge.keep.id, merge.keep.title);
      await tx
        .update(works)
        .set({ popularity: merge.popularity })
        .where(eq(works.id, merge.keep.id));
      await tx.delete(works).where(inArray(works.id, removed));
    }

    // 书的作品的作者换成按名下的版本算出来的写法。并进来的版本也算在留下的那个作品上，所以放在并的后面
    for (const plan of authors) await refreshBookAuthor(tx, plan.workId);
  });
}

// ---------- 报 ----------

/** 按字段数了数（一条资料可能改好几项），多的在前。 */
function countByField(changes: readonly FieldChange[][]): [string, number][] {
  const counts = new Map<string, number>();
  for (const list of changes) {
    for (const change of list) counts.set(change.field, (counts.get(change.field) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** 某一类改动一共涉及多少条资料（一张唱片可能改好几项）。 */
const affected = (plans: { changes: FieldChange[] }[], prefix: string) =>
  plans.filter((plan) => plan.changes.some((change) => change.field.startsWith(prefix))).length;

function reportMusic(total: number, plans: MusicPlan[], unknown: number): void {
  const missing = unknown > 0 ? `，${count(unknown)} 张的原始资料里没有唱片名、重算不了（没动）` : "";
  if (plans.length === 0) {
    console.log(`唱片 ${count(total)} 个版本：都不用改${missing}。`);
    return;
  }
  console.log(
    `唱片 ${count(total)} 个版本：${count(plans.length)} 个要改${missing}。其中版本层要改的 ` +
      count(affected(plans, "edition.")) +
      " 个，流派和说明要改的 " +
      count(affected(plans, "raw.")) +
      " 个。",
  );
  const fields = countByField(plans.map((plan) => plan.changes));
  if (fields.length > 0) {
    console.log("按字段数（一个版本可能改好几项）：");
    for (const [field, n] of fields) console.log(`  ${field.padEnd(22)} ${count(n)}`);
  }
  if (plans.length > 0) {
    console.log(`头 ${Math.min(SAMPLES, plans.length)} 个：`);
    for (const plan of plans.slice(0, SAMPLES)) {
      console.log(`  《${plan.title}》  ${plan.changes.map(describeChange).join("；")}`);
    }
  }
}

const sameStrings = (mine: readonly string[], theirs: readonly string[]) =>
  mine.length === theirs.length && mine.every((name, index) => name === theirs[index]);

/** 一个版本在清单里怎么写：条目编号《标题》表演者（类型；豆瓣的专辑编号，没有就写没有） */
function describeEdition(edition: AlbumEdition): string {
  const type = albumType(edition.descriptors) ?? "类型不明";
  return `${edition.subjectId}《${edition.title}》${edition.artist ?? "（没有表演者）"}（${type}；${
    edition.albumId ? `专辑 ${edition.albumId}` : "没有专辑编号"
  }）`;
}

function reportAlbums(
  total: number,
  plan: AlbumPlan,
  states: (AlbumWorkState & { items: number })[],
): void {
  const itemsOf = new Map(states.map((work) => [work.id, work.items]));
  const moving = plan.groups.filter((group) => group.moves.length > 0);
  const moved = moving.reduce((n, group) => n + group.moves.length, 0);
  const gone = moving.reduce((n, group) => n + group.emptied.length, 0);
  const byRule = moving.filter((group) => group.byRule.length > 0);
  console.log(
    `唱片 ${count(total)} 个作品：${count(moving.length)} 张专辑分在了几个作品下，${count(moved)} 个版本要挪到留下的作品下，` +
      `${count(gone)} 个作品腾空后删掉；其中${count(byRule.length)} 张有只按规矩并进来的版本（豆瓣没有专辑编号佐证）。`,
  );
  if (moving.length > 0) console.log("  每张专辑的版本（留的第一个）：");
  for (const group of moving) {
    const from = [...new Set(group.moves.map((move) => move.from))];
    const items = from.reduce((n, id) => n + (itemsOf.get(id) ?? 0), 0);
    const ruleOnly = new Set(group.byRule);
    const mark = (edition: AlbumEdition) => (ruleOnly.has(edition.subjectId) ? "＊" : "");
    console.log(
      `  ${group.editions.map((edition) => mark(edition) + describeEdition(edition)).join("  +  ")}  →  留下作品 ${group.workId ?? "（新建）"}` +
        `${items ? `，带着 ${items} 件藏品` : ""}`,
    );
  }
  if (byRule.length > 0) {
    console.log("  （＊ 是只按规矩并进来的：标题、表演者一样，类型不冲突，可它和组里别的版本没有同一个豆瓣专辑编号连着）");
  }
  const stateOf = new Map(states.map((work) => [work.id, work]));
  // 留着现成作品的那些（不新建的）
  const kept = plan.groups.filter(
    (group): group is AlbumGroupPlan & { workId: string } => group.workId !== null,
  );
  const sameFacts = (group: { workId: string; work: AlbumWork }) => {
    const state = stateOf.get(group.workId);
    return (
      state !== undefined &&
      state.title === group.work.title &&
      state.popularity === group.work.popularity &&
      sameData(state.attributes, group.work.attributes)
    );
  };
  // 作品层的字段在清单里叫什么
  const LABELS: Record<string, string> = {
    artist: "艺术家",
    albumType: "专辑类型",
    firstReleaseYear: "首发年份",
    genre: "流派",
  };
  // 作品的哪几项和名下的版本对不上
  const factChanges = (state: AlbumWorkState, work: AlbumWork): string[] => {
    const keys = [...new Set([...Object.keys(state.attributes), ...Object.keys(work.attributes)])].filter(
      (key) => !sameData(state.attributes[key], work.attributes[key]),
    );
    return [
      ...(state.title !== work.title ? ["标题"] : []),
      ...(state.popularity !== work.popularity ? ["热度"] : []),
      ...keys.map((key) => LABELS[key] ?? key),
    ];
  };
  // 多数是还没把豆瓣的专辑编号记到作品上
  const needsAlbumId = kept.filter((group) => stateOf.get(group.workId)?.albumId !== group.work.albumId);
  const refacts = kept.filter((group) => !sameFacts(group));
  if (needsAlbumId.length > 0) console.log(`有 ${count(needsAlbumId.length)} 个作品要记上豆瓣的专辑编号。`);
  // 别名是按名下版本的标题、条目页上的又名算出来的（见 albumNames）：并起来的专辑里有另一种文字的标题、
  // 或者条目页上写着又名时才有
  const named = kept.filter(
    (group) =>
      (group.work.chineseName !== null || group.work.aliases.length > 0) &&
      stateOf.get(group.workId)?.checked !== true &&
      (stateOf.get(group.workId)?.chineseName !== group.work.chineseName ||
        !sameStrings(stateOf.get(group.workId)?.aliases ?? [], group.work.aliases)),
  );
  if (named.length > 0) {
    console.log(`有 ${count(named.length)} 张专辑按版本的标题和又名算出了别名，记到作品上：`);
    for (const group of named) {
      console.log(`  《${group.work.title}》  ${group.work.aliases.join("  /  ")}`);
    }
  }
  if (refacts.length > 0) {
    // 多数是模板加了字段（专辑类型、首发年份、流派），或者名下的版本多了、少了
    console.log(`另外 ${count(refacts.length)} 个作品的资料和名下的版本对不上，要改。按改的是哪几项数：`);
    const kinds = new Map<string, number>();
    for (const group of refacts) {
      const kind = factChanges(stateOf.get(group.workId)!, group.work).join("、");
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    for (const [kind, n] of [...kinds].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${kind}  ${count(n)} 个`);
    }
    // 标题变了的挨个列出来，别的不列
    const retitled = refacts.filter((group) => stateOf.get(group.workId)?.title !== group.work.title);
    if (retitled.length > 0) {
      console.log(`  其中 ${count(retitled.length)} 个要改标题（头 ${Math.min(SAMPLES, retitled.length)} 个）：`);
      for (const group of retitled.slice(0, SAMPLES)) {
        const state = stateOf.get(group.workId)!;
        console.log(`  《${state.title}》 → 《${group.work.title}》  ${factChanges(state, group.work).join("、")}`);
      }
    }
  }
}

function reportBindings(total: number, editions: { editionId: string; title: string }[], plans: BindingPlan[]): void {
  if (plans.length === 0) {
    console.log(`书的版本 ${count(total)} 个：装帧都不用改。`);
    return;
  }
  const titles = new Map(editions.map((edition) => [edition.editionId, edition.title]));
  const normalised = plans.filter((plan) => plan.after !== null).length;
  const dropped = plans.length - normalised;
  console.log(
    `书的版本 ${count(total)} 个：${count(plans.length)} 个的装帧要改，其中 ${count(normalised)} 个归到模板里的写法上` +
      (dropped > 0 ? `，${count(dropped)} 个写的不是装帧（开本、コミック这些），去掉` : "") +
      "。各种写法：",
  );
  // 每种写法一行：原来的 → 归成什么（几个）
  const pairs = new Map<string, { before: unknown; after: string | null; n: number; example: string }>();
  for (const plan of plans) {
    const key = `${JSON.stringify(plan.before)}→${plan.after}`;
    const pair = pairs.get(key);
    if (pair) pair.n++;
    else pairs.set(key, { before: plan.before, after: plan.after, n: 1, example: titles.get(plan.editionId) ?? "" });
  }
  for (const pair of [...pairs.values()].sort((a, b) => b.n - a.n)) {
    console.log(`  ${String(pair.before)} → ${pair.after ?? "（没有）"}（${pair.n}，比如《${pair.example}》）`);
  }
}

function reportAuthors(total: number, plans: AuthorPlan[]): void {
  if (plans.length === 0) {
    console.log(`书 ${count(total)} 个作品的作者都和名下的版本对得上。`);
    return;
  }
  console.log(
    `书 ${count(total)} 个作品：${count(plans.length)} 个的作者和名下的版本对不上，换成评价人数最多的那个版本的写法：`,
  );
  for (const plan of plans.slice(0, SAMPLES)) {
    console.log(`  《${plan.title}》  ${plan.before ?? "（没有）"}  →  ${plan.after}`);
  }
  if (plans.length > SAMPLES) console.log(`  ……还有 ${count(plans.length - SAMPLES)} 个`);
}

function reportMerges(
  total: number,
  merges: BookMerge[],
  bookWorks: (BookWork & { items: number; editionFacts: BookEditionAuthor[] })[],
): void {
  const itemsOf = new Map(bookWorks.map((work) => [work.id, work.items]));
  const describe = (work: BookWork) =>
    `《${work.title}》${work.author}（热度 ${work.popularity ?? 0}，${work.editions} 个版本` +
    (itemsOf.get(work.id) ? `，${itemsOf.get(work.id)} 件藏品` : "") +
    "）";
  console.log(`书 ${count(total)} 个作品：${count(merges.length)} 组是同一本书分成了几个作品，并到一起。`);
  for (const merge of merges) {
    console.log(`  留 ${describe(merge.keep)}；并进来 ${merge.removed.map(describe).join("、")}`);
  }
}

const { db, close } = openDb();
try {
  // 唱片的版本层和原始资料
  const states = await loadMusic(db);
  // 原始资料里没有唱片名的重算不了（见 musicFromRaw），归专辑也不算它们
  const known = states.filter((state) => typeof state.raw.title === "string" && state.raw.title !== "");

  // 同一张专辑并到一起：按重算以后的资料归
  const after = new Map(
    known.map((state) => [state.subjectId, planMusic(state)?.next.raw ?? state.raw] as const),
  );
  const albumEditions: AlbumEdition[] = known.map((state) => ({
    editionId: state.editionId,
    workId: state.workId,
    ...releaseInfo(state.subjectId, after.get(state.subjectId)!),
  }));
  const albumWorks = await loadAlbumWorks(db);
  const albums = planAlbums(albumEditions, albumWorks);
  // 先不并的时候，要挪版本的专辑这次不动。它们留下的那个作品要等版本挪过来资料才算得准，也一起留着
  const held = merge ? [] : albums.groups.filter((group) => group.moves.length > 0);
  const toWrite: AlbumPlan = { groups: albums.groups.filter((group) => !held.includes(group)) };

  // 这次要并的专辑，它的版本最后挂在留下的那个作品下：版本名按那个作品的标题算
  const finalTitles = new Map<string, string>();
  for (const group of toWrite.groups) {
    for (const edition of group.editions) finalTitles.set(edition.subjectId, group.work.title);
  }
  const plans = known.flatMap((state) => {
    const plan = planMusic({ ...state, workTitle: finalTitles.get(state.subjectId) ?? state.workTitle });
    return plan ? [plan] : [];
  });
  reportMusic(states.length, plans, states.length - known.length);
  reportAlbums(albumWorks.length, albums, albumWorks);
  if (held.length > 0) {
    console.log(`  这次先不并（--no-merge）：这 ${count(held.length)} 张专辑的版本先不挪，等资料读全了再并。`);
  }

  // 书的装帧
  const bookEditions = await loadBookEditions(db);
  const bindings = bookEditions.flatMap((edition) => {
    const plan = planBinding(edition.editionId, edition.attributes);
    return plan ? [plan] : [];
  });
  reportBindings(
    bookEditions.length,
    bookEditions,
    bindings,
  );

  // 同一本书
  const bookWorks = await loadBookWorks(db);
  const merges = groupBooks(bookWorks);
  reportMerges(bookWorks.length, merges, bookWorks);
  if (!merge && merges.length > 0) {
    console.log(`  这次先不并（--no-merge）：这 ${count(merges.length)} 组书先不动。`);
  }
  const heldCount = held.length + (merge ? 0 : merges.length);

  // 书的作者的写法按最后留在的那个作品名下的版本算：这次并的话，并进来的版本的作者算在留下的作品上，并掉的作品不用管
  const mergingBooks = merge ? merges : [];
  const gone = new Set(mergingBooks.flatMap((merge) => merge.removed.map((work) => work.id)));
  const editionsOf = new Map(bookWorks.map((work) => [work.id, [...work.editionFacts]] as const));
  for (const merge of mergingBooks) {
    editionsOf.set(merge.keep.id, [
      ...(editionsOf.get(merge.keep.id) ?? []),
      ...merge.removed.flatMap((work) => editionsOf.get(work.id) ?? []),
    ]);
  }
  const authors = bookWorks.flatMap((work): AuthorPlan[] => {
    if (gone.has(work.id)) return [];
    const author = bookAuthorOf(editionsOf.get(work.id) ?? []);
    return author !== null && author !== work.author
      ? [{ workId: work.id, title: work.title, before: work.author, after: author }]
      : [];
  });
  reportAuthors(bookWorks.length, authors);

  const merging = toWrite.groups.filter((group) => group.moves.length > 0).length;
  const total =
    plans.length + toWrite.groups.length + bindings.length + mergingBooks.length + authors.length;
  if (total === 0) {
    console.log(heldCount > 0 ? "\n要并的留着不动（--no-merge），别的什么都不用改。" : "\n什么都不用改。");
  } else if (!apply) {
    console.log(
      `\n以上只是演练，什么都没动${heldCount > 0 ? "（要并的这次不动）" : ""}。确认没问题后加上 --apply 写进去：npm run catalog:rebuild -- --apply${merge ? "" : " --no-merge"}`,
    );
  } else {
    await writeAll(db, plans, toWrite, albumWorks, bindings, mergingBooks, authors);
    console.log(
      `\n写进去了：${count(plans.length)} 个唱片的版本、并了 ${count(merging)} 张专辑、${count(bindings.length)} 个书的版本的装帧、并了 ${count(mergingBooks.length)} 组书、改了 ${count(authors.length)} 个书的作者的写法` +
        (heldCount > 0 ? `；要并的 ${count(heldCount)} 组这次没动（--no-merge）` : "") +
        "。界面上已经生效，不用重新导入。",
    );
  }
} finally {
  await close();
}
