// 导入脚本里的解析规则改了以后，把公共目录里的资料按新的规则重算一遍。不访问任何网站，只用库里存着的原始资料
// （external_ids.raw），所以什么时候跑都行，也不会被豆瓣拦。
//
//   唱片：按当初从豆瓣读到的资料重新算流派和说明，补上版本层的形态、媒体格式、版本名、发行日期、厂牌、条形码
//   书：装帧归到模板里的几种装帧上
//   两样的作品都跟着条目重算：标题、基本信息、热度（唱片的别名从“又名”里来）。
//   目录里一个条目一个作品、一个版本，不归并（见 src/lib/catalog/store/subjects.ts）；以前并到一起的，
//   迁移 0023 每个只留了评价人数最多的那一条
// 游戏不在这儿：它们的资料在 LaunchBox 的数据包里，用 npm run catalog:games -- --refresh 重套。
//
// 用法：
//   npm run catalog:rebuild                       只看会改什么，什么都不动
//   npm run catalog:rebuild -- --apply            写进库里（要么全写进去，要么一条都不写）
// 可以重复运行：套过一遍以后再跑，什么都不会变。
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { editions, externalIds, works } from "../src/db/schema.ts";
import {
  bookWork,
  describeChange,
  planBinding,
  planMusic,
  planWork,
  type BindingPlan,
  type FieldChange,
  type MusicPlan,
  type WorkPlan,
  type WorkState,
} from "../src/lib/catalog/rebuild.ts";
import { openDb } from "./lib/cli.mts";
import type { Db } from "./lib/import-works.mts";
import { retitleItems } from "../src/lib/catalog/store/shared.ts";
import { textOf } from "../src/lib/catalog/raw.ts";

const USAGE = "用法：npm run catalog:rebuild [-- --apply]     不带 --apply 是只看会改什么，什么都不动";
const apply = process.argv.includes("--apply");
// 不认识的参数多半是写错了，别让人以为跑过了
if (process.argv.slice(2).some((arg) => arg !== "--apply")) {
  console.error(USAGE);
  process.exit(1);
}

// 一条语句里的参数不能太多，分批写（同 catalog-aliases.mts）
const BATCH = 5000;
// 报改动时最多列这么多条
const SAMPLES = 15;

const count = (n: number) => n.toLocaleString("zh-CN");

// ---------- 读 ----------

/** 目录里的一个条目：公共目录里的版本、记着原始资料的那一行，连同它的作品现在存着的资料。 */
interface SubjectRow {
  editionId: string;
  rowId: string;
  // douban（书）、douban-music（唱片）
  source: string;
  subjectId: string;
  raw: Record<string, unknown>;
  // 版本现在存着的资料
  attributes: Record<string, unknown>;
  work: WorkState;
  // 作品名下有几个目录里的版本
  catalogEditions: number;
}

/** 目录里的书和唱片的条目。只看公共目录里的版本和公共目录里的作品。 */
async function loadSubjects(db: Db): Promise<SubjectRow[]> {
  const rows = await db
    .select({
      editionId: editions.id,
      rowId: externalIds.id,
      source: externalIds.source,
      subjectId: externalIds.externalId,
      raw: externalIds.raw,
      attributes: editions.attributes,
      // 只能配合查询构造器用：作品那一列要带着表名，不然和子查询里的 editions 分不清
      catalogEditions: sql<number>`(select count(*)::int from ${editions} where ${editions.workId} = ${works.id} and ${editions.ownerSpaceId} is null)`,
      workId: works.id,
      title: works.title,
      workAttributes: works.attributes,
      popularity: works.popularity,
      chineseName: works.chineseName,
      aliases: works.aliases,
      checkedAt: works.aliasesCheckedAt,
    })
    .from(externalIds)
    .innerJoin(editions, eq(externalIds.editionId, editions.id))
    .innerJoin(works, eq(editions.workId, works.id))
    .where(
      and(
        inArray(externalIds.source, ["douban", "douban-music"]),
        isNull(works.ownerSpaceId),
        isNull(editions.ownerSpaceId),
      ),
    );
  return rows.map((row) => ({
    editionId: row.editionId,
    rowId: row.rowId,
    source: row.source,
    subjectId: row.subjectId,
    raw: row.raw,
    attributes: row.attributes,
    work: {
      workId: row.workId,
      title: row.title,
      attributes: row.workAttributes,
      popularity: row.popularity,
      chineseName: row.chineseName ?? null,
      aliases: row.aliases ?? [],
      checked: row.checkedAt !== null,
    },
    catalogEditions: row.catalogEditions,
  }));
}

/**
 * 作品跟着条目重算的才给出去：名下就这一个目录版本的。迁移 0023 以后目录里的书和唱片都是这样；
 * 万一还有名下不止一个目录版本的（手工并进去的），不能跟着其中一条换，不给，只重算它的版本
 */
const following = (row: SubjectRow): WorkState | undefined =>
  row.catalogEditions === 1 ? row.work : undefined;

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

/** 把算出来的改动写进库。一个事务：要么全写进去，要么一条都不写。 */
async function writeAll(
  db: Db,
  music: MusicPlan[],
  bindings: BindingPlan[],
  workPlans: WorkPlan[],
): Promise<void> {
  await db.transaction(async (tx) => {
    // 版本层：唱片的和书的装帧
    await writeEditions(tx, [
      ...music.map((plan) => ({ id: plan.editionId, attributes: plan.next.attributes })),
      ...bindings.map((plan) => ({ id: plan.editionId, attributes: plan.attributes })),
    ]);
    // 唱片的原始资料
    const rawRows = music.map((plan) => ({ id: plan.rowId, raw: plan.next.raw }));
    for (let start = 0; start < rawRows.length; start += BATCH) {
      await tx.execute(
        sql`update external_ids set raw = v.raw
            from jsonb_to_recordset(${JSON.stringify(rawRows.slice(start, start + BATCH))}::jsonb)
              as v(id uuid, raw jsonb)
            where external_ids.id = v.id`,
      );
    }
    // 作品跟着条目换：只写变了的那几项。标题变了的，名下藏品的展示标题跟着换
    for (const plan of workPlans) {
      await tx.update(works).set(plan.set).where(eq(works.id, plan.workId));
      if (plan.set.title !== undefined) await retitleItems(tx, plan.workId, plan.set.title);
    }
  });
}

// ---------- 报 ----------

/** 某一类改动一共涉及多少条资料（一个版本可能改好几项）。 */
const affected = (plans: { changes: FieldChange[] }[], prefix: string) =>
  plans.filter((plan) => plan.changes.some((change) => change.field.startsWith(prefix))).length;

/** 按改的是哪几项数一遍，每个字段一行。 */
function reportFields(changes: readonly FieldChange[]): void {
  const counts = new Map<string, number>();
  for (const change of changes) counts.set(change.field, (counts.get(change.field) ?? 0) + 1);
  for (const [field, n] of [...counts].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${field.padEnd(22)} ${count(n)}`);
  }
}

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
      " 个，作品要改的 " +
      count(affected(plans, "work.")) +
      " 个。",
  );
  console.log("按字段数（一个版本可能改好几项）：");
  reportFields(plans.flatMap((plan) => plan.changes));
  console.log(`头 ${Math.min(SAMPLES, plans.length)} 个：`);
  for (const plan of plans.slice(0, SAMPLES)) {
    console.log(`  《${plan.title}》  ${plan.changes.map(describeChange).join("；")}`);
  }
}

function reportBindings(
  total: number,
  editions: { editionId: string; title: string }[],
  plans: BindingPlan[],
): void {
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

function reportBookWorks(total: number, plans: WorkPlan[]): void {
  if (plans.length === 0) {
    console.log(`书 ${count(total)} 个条目：作品的标题和作者都和条目对得上。`);
    return;
  }
  console.log(`书 ${count(total)} 个条目：${count(plans.length)} 个的作品和条目对不上，按条目重算。按改的是哪几项数：`);
  reportFields(plans.flatMap((plan) => plan.changes));
  // 标题变了的挨个列出来，别的不列
  const retitled = plans.filter((plan) => plan.set.title !== undefined);
  if (retitled.length > 0) {
    console.log(`  其中 ${count(retitled.length)} 个要改标题（头 ${Math.min(SAMPLES, retitled.length)} 个）：`);
    for (const plan of retitled.slice(0, SAMPLES)) {
      const change = plan.changes.find((item) => item.field === "title")!;
      console.log(`  《${String(change.before)}》 → 《${String(change.after)}》`);
    }
  }
}

// ---------- 做 ----------

const { db, close } = openDb();
try {
  const subjects = await loadSubjects(db);

  // 唱片：原始资料里没有唱片名的重算不了（见 musicFromRaw）
  const records = subjects.filter((row) => row.source === "douban-music");
  const music: MusicPlan[] = [];
  for (const row of records) {
    const plan = planMusic({
      editionId: row.editionId,
      rowId: row.rowId,
      subjectId: row.subjectId,
      raw: row.raw,
      attributes: row.attributes,
      workTitle: row.work.title,
      work: following(row),
    });
    if (plan) music.push(plan);
  }
  reportMusic(records.length, music, records.filter((row) => textOf(row.raw.title) === null).length);

  // 书：版本上的装帧，和作品。原始资料里没有书名的，作品算不了（见 bookWork），只算装帧
  const books = subjects.filter((row) => row.source === "douban");
  const bindings = books.flatMap((row) => planBinding(row.editionId, row.attributes) ?? []);
  reportBindings(
    books.length,
    books.map((row) => ({ editionId: row.editionId, title: row.work.title })),
    bindings,
  );
  const bookWorks = books.flatMap((row): WorkPlan[] => {
    const state = following(row);
    const facts = state ? bookWork(row.raw) : null;
    const plan = state && facts ? planWork(state, facts) : null;
    return plan ? [plan] : [];
  });
  reportBookWorks(books.length, bookWorks);

  // 唱片的作品要改的算在它那个版本的改动里（见 planMusic 的 next.work），写的时候一起写
  const workPlans = [...bookWorks, ...music.flatMap((plan) => plan.next.work ?? [])];
  const total = music.length + bindings.length + bookWorks.length;
  if (total === 0) {
    console.log("\n什么都不用改。");
  } else if (!apply) {
    console.log("\n以上只是演练，什么都没动。确认没问题后加上 --apply 写进去：npm run catalog:rebuild -- --apply");
  } else {
    await writeAll(db, music, bindings, workPlans);
    console.log(
      `\n写进去了：${count(music.length)} 个唱片的版本（连同它们的作品）、${count(bindings.length)} 个书的版本的装帧、` +
        `${count(bookWorks.length)} 个书的作品。界面上已经生效，不用重新导入。`,
    );
  }
} finally {
  await close();
}
