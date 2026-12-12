import "server-only";
// 保存的第一步：认出要存进的类别和它用的模板，修改时读出原来的作品和版本，再定下这次挂在哪个作品、哪个版本下。
// 只能在服务器端使用。
import { and, eq } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { editions, items, works } from "../../../db/schema.ts";
import { categoryChangeError, type CategoryInfo } from "../../categories/model.ts";
import { findCategory } from "../../categories/queries.ts";
import { FREE_TEMPLATE } from "../../templates/built-in.ts";
import type { Format, TemplateDef } from "../../templates/definition.ts";
import { TemplateSet, templateOf } from "../../templates/model.ts";
import { listTemplates } from "../../templates/queries.ts";
import { isFormat } from "../../templates/values.ts";
import { normalizeTagNames } from "../../tags/normalize.ts";
import type { ItemPayload } from "../payload.ts";
import { editionVisibleToSpace, visibleToSpace } from "../queries/sql.ts";
import type { Current, SaveRefusal, Saving } from "./context.ts";

type Prepared = { ok: true; saving: Saving } | ({ ok: false } & SaveRefusal);

const refuse = (error: string): Prepared => ({ ok: false, error });

/** 这次保存挂在哪个作品、哪个版本下，以及归属和形态。 */
interface TargetBinding {
  workId: string | null;
  workOwned: boolean;
  editionId: string | null;
  editionOwned: boolean;
  storedFormat: Format | null;
  title: string;
}

/** 修改已有藏品时读出它现在的归属，并核对换类别是否允许。 */
async function loadCurrentItem(
  spaceId: string,
  itemId: string,
  target: CategoryInfo,
): Promise<{ ok: true; current: Current } | ({ ok: false } & SaveRefusal)> {
  const [row] = await db
    .select({ item: items, edition: editions, work: works })
    .from(items)
    .leftJoin(editions, eq(items.editionId, editions.id))
    .leftJoin(works, eq(editions.workId, works.id))
    .where(and(eq(items.id, itemId), eq(items.spaceId, spaceId)))
    .limit(1);
  if (!row) return { ok: false, error: "找不到这个藏品，它可能已经被删除了" };

  const current: Current = {
    itemId: row.item.id,
    category: await findCategory(spaceId, row.item.category),
    workId: row.work?.id ?? null,
    workTitle: row.work?.title ?? null,
    editionId: row.edition?.id ?? null,
    editionFormat: isFormat(row.edition?.attributes.format) ? row.edition.attributes.format : null,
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
  if (changeError) return { ok: false, error: changeError };
  return { ok: true, current };
}

/** 认出这次要挂在哪个作品和版本下，以及该不该沿用目录里的标题。 */
async function resolveTargetBinding(
  spaceId: string,
  payload: ItemPayload,
  template: TemplateDef,
  current: Current | null,
): Promise<{ ok: true; binding: TargetBinding } | ({ ok: false } & SaveRefusal)> {
  // owned 说的是归不归这个空间：归的能改，不归的（公共目录里的）只能引用
  const binding: TargetBinding = {
    workId: current?.workId ?? null,
    workOwned: current?.workOwned ?? false,
    editionId: current?.editionId ?? null,
    editionOwned: current?.editionOwned ?? false,
    storedFormat: current?.editionFormat ?? null,
    title: payload.title,
  };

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
    if (!row) return { ok: false, error: "选中的版本不存在了，请刷新页面重试" };
    // 作品按模板记，几个类别可以共用一个模板，所以比的是模板
    if (row.work.templateId !== template.id) {
      return { ok: false, error: "选中的版本不属于这个类别" };
    }
    binding.workId = row.work.id;
    binding.workOwned = row.work.ownerSpaceId === spaceId;
    binding.editionId = row.edition.id;
    binding.editionOwned = row.edition.ownerSpaceId === spaceId;
    binding.storedFormat = isFormat(row.edition.attributes.format)
      ? row.edition.attributes.format
      : null;
    // 藏品的展示标题是那样东西的名字，跟着走
    binding.title = row.work.title;
  } else if (!current && payload.workId) {
    const [work] = await db
      .select()
      .from(works)
      .where(and(eq(works.id, payload.workId), visibleToSpace(spaceId)))
      .limit(1);
    if (!work) return { ok: false, error: "你选的那个已经不在了，请刷新页面重试" };
    if (work.templateId !== template.id) {
      return { ok: false, error: "你选的不属于这个类别" };
    }
    // 标题跟着已有的作品走，版本等下新建
    binding.workId = work.id;
    binding.workOwned = work.ownerSpaceId === spaceId;
    binding.editionId = null;
    binding.editionOwned = false;
    binding.storedFormat = null;
    binding.title = work.title;
  }
  // 挂的是公共目录里的作品：标题跟着目录里的走，不认提交上来的
  if (current && binding.workId === current.workId && !binding.workOwned && current.workTitle) {
    binding.title = current.workTitle;
  }
  return { ok: true, binding };
}

export async function prepare(spaceId: string, payload: ItemPayload): Promise<Prepared> {
  const target = await findCategory(spaceId, payload.category);
  if (!target) return refuse("请选择类别");
  const templates = new TemplateSet(await listTemplates(spaceId));
  // 自由添加没有模板，按 FREE_TEMPLATE 来记，这样下面读取字段的代码只有一套
  const info = templates.forCategory(target);
  if (target.templateId && !info) return refuse("这个类别用的模板已经不在了，请换一个类别");
  const template = templateOf(info) ?? FREE_TEMPLATE;

  // 标签没传表示不改
  const tagNames = payload.tags === undefined ? null : normalizeTagNames(payload.tags);

  let current: Current | null = null;
  if (payload.id) {
    const loaded = await loadCurrentItem(spaceId, payload.id, target);
    if (!loaded.ok) return loaded;
    current = loaded.current;
  }

  const bound = await resolveTargetBinding(spaceId, payload, template, current);
  if (!bound.ok) return bound;

  return {
    ok: true,
    saving: {
      spaceId,
      payload,
      target,
      template,
      tagNames,
      current,
      ...bound.binding,
      // 后面几步填
      format: bound.binding.storedFormat ?? undefined,
      workAttributes: {},
      editionAttributes: {},
      reused: false,
      handlesWork: false,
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
