import "server-only";
// 保存的第一步：认出要存进的类别和它用的模板，修改时读出原来的作品和版本，再定下这次挂在哪个作品、哪个版本下。
// 只能在服务器端使用。
import { and, eq } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { editions, items, works } from "../../../db/schema.ts";
import { categoryChangeError } from "../../categories/model.ts";
import { findCategory } from "../../categories/queries.ts";
import { TemplateSet, templateOf } from "../../templates/model.ts";
import { listTemplates } from "../../templates/queries.ts";
import { normalizeTagNames } from "../../tags/normalize.ts";
import type { ItemPayload } from "../payload.ts";
import { editionVisibleToSpace, visibleToSpace } from "../queries/sql.ts";
import type { Current, SaveRefusal, Saving } from "./context.ts";
import { FREE_TEMPLATE } from "../../templates/built-in.ts";
import { isFormat } from "../../templates/values.ts";
import type { Format } from "../../templates/definition.ts";

export type Prepared = { ok: true; saving: Saving } | ({ ok: false } & SaveRefusal);

const refuse = (error: string): Prepared => ({ ok: false, error });

export async function prepare(spaceId: string, payload: ItemPayload): Promise<Prepared> {
  const target = await findCategory(spaceId, payload.category);
  if (!target) return refuse("请选择类别");
  const templates = new TemplateSet(await listTemplates(spaceId));
  // 自由添加没有模板，按 FREE_TEMPLATE 来记，这样下面读取字段的代码只有一套
  const info = templates.forCategory(target);
  if (target.templateId && !info) return refuse("这个类别用的模板已经不在了，请换一个类别");
  // 这个类别用的模板，连同它实际用的字段
  const template = templateOf(info) ?? FREE_TEMPLATE;

  // 标签没传表示不改
  const tagNames = payload.tags === undefined ? null : normalizeTagNames(payload.tags);

  // ---------- 修改时先读出原来的作品和版本 ----------
  let current: Current | null = null;
  if (payload.id) {
    const [row] = await db
      .select({ item: items, edition: editions, work: works })
      .from(items)
      .leftJoin(editions, eq(items.editionId, editions.id))
      .leftJoin(works, eq(editions.workId, works.id))
      .where(and(eq(items.id, payload.id), eq(items.spaceId, spaceId)))
      .limit(1);
    if (!row) return refuse("找不到这个藏品，它可能已经被删除了");
    current = {
      itemId: row.item.id,
      category: await findCategory(spaceId, row.item.category),
      workId: row.work?.id ?? null,
      workTitle: row.work?.title ?? null,
      editionId: row.edition?.id ?? null,
      editionFormat: isFormat(row.edition?.attributes.format)
        ? row.edition.attributes.format
        : null,
      workOwned: row.work?.ownerSpaceId === spaceId,
      editionOwned: row.edition?.ownerSpaceId === spaceId,
      areaId: row.item.areaId,
    };
    // 换类别有限制：记了作品和版本的标品只能换成字段相同的类别
    const changeError = categoryChangeError(
      current.category ?? undefined,
      target,
      current.editionId !== null,
    );
    if (changeError) return refuse(changeError);
  }

  // ---------- 这次挂在哪个版本、哪样作品下 ----------
  // owned 说的是归不归这个空间：归的能改，不归的（公共目录里的）只能引用
  let workId = current?.workId ?? null;
  let workOwned = current?.workOwned ?? false;
  let editionId = current?.editionId ?? null;
  let editionOwned = current?.editionOwned ?? false;
  // 现在挂着的版本原来的形态
  let storedFormat: Format | null = current?.editionFormat ?? null;
  let title = payload.title;

  // 选了现成的版本，或者修改时换到了别的版本上：读出来，藏品就挂到它上面
  if (payload.editionId && payload.editionId !== current?.editionId) {
    const [row] = await db
      .select({ edition: editions, work: works })
      .from(editions)
      .innerJoin(works, eq(editions.workId, works.id))
      .where(
        and(
          eq(editions.id, payload.editionId),
          visibleToSpace(spaceId),
          editionVisibleToSpace(spaceId),
        ),
      )
      .limit(1);
    if (!row) return refuse("选中的版本不存在了，请刷新页面重试");
    // 作品按模板记，几个类别可以共用一个模板，所以比的是模板
    if (row.work.templateId !== template.id) {
      return refuse("选中的版本不属于这个类别");
    }
    workId = row.work.id;
    workOwned = row.work.ownerSpaceId === spaceId;
    editionId = row.edition.id;
    editionOwned = row.edition.ownerSpaceId === spaceId;
    storedFormat = isFormat(row.edition.attributes.format)
      ? row.edition.attributes.format
      : null;
    // 藏品的展示标题是那样东西的名字，跟着走
    title = row.work.title;
  } else if (!current && payload.workId) {
    const [work] = await db
      .select()
      .from(works)
      .where(and(eq(works.id, payload.workId), visibleToSpace(spaceId)))
      .limit(1);
    if (!work) return refuse("你选的那个已经不在了，请刷新页面重试");
    if (work.templateId !== template.id) {
      return refuse("你选的不属于这个类别");
    }
    // 标题跟着已有的作品走，版本等下新建
    workId = work.id;
    workOwned = work.ownerSpaceId === spaceId;
    editionId = null;
    editionOwned = false;
    storedFormat = null;
    title = work.title;
  }
  // 挂的是公共目录里的作品：标题跟着目录里的走，不认提交上来的
  if (current && workId === current.workId && !workOwned && current.workTitle) {
    title = current.workTitle;
  }

  return {
    ok: true,
    saving: {
      spaceId,
      payload,
      target,
      template,
      tagNames,
      current,
      workId,
      workOwned,
      editionId,
      editionOwned,
      title,
      storedFormat,
      // 后面几步填
      format: storedFormat ?? undefined,
      workAttributes: {},
      editionAttributes: {},
      reused: false,
      handlesWork: false,
      fillIn: null,
      note: undefined,
      fieldErrors: {},
      itemAttributes: {},
      relations: payload.relations,
      photos: [],
      coverMediaId: undefined,
      areaId: null,
    },
  };
}
