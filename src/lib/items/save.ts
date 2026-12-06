// 保存藏品：新建或者修改。只能在服务器端使用。
import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { areas, editions, items, media, works, workRelations } from "@/db/schema";
import { categoryChangeError, type CategoryInfo } from "@/lib/categories/model";
import { findCategory } from "@/lib/categories/queries";
import { TemplateSet, templateOf } from "@/lib/templates/model";
import { listTemplates } from "@/lib/templates/queries";
import { FREE_TEMPLATE, isFormat, type Format } from "@/lib/templates/registry";
import { mergeErrors, parseLayer, type Attributes } from "@/lib/templates/validation";
import { pruneUnusedTags, setItemTags } from "@/lib/tags/queries";
import { normalizeTagNames } from "@/lib/tags/normalize";
import { attachPhotos, setEditionCover } from "@/lib/media/queries";
import type { ItemPayload } from "./payload";
import { findSameThing } from "./queries";
import { fillBlanks } from "./same-thing";

export type SaveResult =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> };

const fail = (error: string): SaveResult => ({ ok: false, error });

// 归这个空间的作品，或者公共目录里的作品。公共目录不归任何空间，所有空间都能引用。
const visibleToSpace = (spaceId: string) =>
  sql`(${works.ownerSpaceId} = ${spaceId} or ${works.ownerSpaceId} is null)`;
const editionVisibleToSpace = (spaceId: string) =>
  sql`(${editions.ownerSpaceId} = ${spaceId} or ${editions.ownerSpaceId} is null)`;

interface PhotoInput {
  mediaId: string;
  isCover: boolean;
}

interface Current {
  itemId: string;
  // 现在所在的类别。认不出来时是 null，比如类别已经被删掉了
  category: CategoryInfo | null;
  workId: string | null;
  workTitle: string | null;
  editionId: string | null;
  // 版本层存的形态
  editionFormat: Format | null;
  // 作品和版本是不是归这个空间所有。公共目录里的不归，只能引用，不能改。
  workOwned: boolean;
  editionOwned: boolean;
  areaId: string | null;
}

/** 新建藏品时，作品和版本从哪里来。 */
const NEW = "new"; // 新建作品和版本
const EXISTING = "existing"; // 选用已有版本
const UNDER_WORK = "underWork"; // 在已有作品下新增版本
const EDIT = "edit"; // 修改

/**
 * 保存一个藏品。
 *
 * 新建时分三种情况，由表单传来的编号决定：
 * - 带 editionId：选用已有版本，作品和版本的信息都不动。
 * - 带 workId：在已有作品下新增一个版本。
 * - 都没有：新建作品和版本。
 *
 * 要新建作品的时候（最后一种情况，或者把没记作品和版本的旧藏品改成标品），先找找这样东西录过没有
 * （见 same-thing.ts）：作品用户看不见，录重了也没法收拾，所以由系统归到已有的作品下，找不到才真的新建。
 *
 * 带 id 时是修改：藏品、它的版本和作品都按提交的内容更新。
 * 作品或版本要是来自公共目录（不归这个空间），就只能改藏品这一层，它们原样不动。
 *
 * 类别用的模板决定按哪套字段来记。自由添加没有模板，也没有作品和版本，信息全记在藏品层。
 */
export async function saveItem(
  spaceId: string,
  payload: ItemPayload,
): Promise<SaveResult> {
  const target = await findCategory(spaceId, payload.category);
  if (!target) return fail("请选择类别");
  const templates = new TemplateSet(await listTemplates(spaceId));
  // 自由添加没有模板，按 FREE_TEMPLATE 来记，这样下面读取字段的代码只有一套
  const info = templates.forCategory(target);
  if (target.templateId && !info) return fail("这个类别用的模板已经不在了，请换一个类别");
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
    if (!row) return fail("找不到这个藏品，它可能已经被删除了");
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
    if (changeError) return fail(changeError);
  }

  const mode = current
    ? EDIT
    : payload.editionId
      ? EXISTING
      : payload.workId
        ? UNDER_WORK
        : NEW;

  // 引用的是公共目录里的作品或版本时，它们是现成的，这个空间只能改藏品这一层：
  // 不改它们，也不换版本的封面。藏品的展示标题跟着公共目录里的作品走。
  // 还没有作品和版本的藏品（比如自由添加的刚改成标品）不算引用，下面会新建。
  // 新建时要是找到了已经录过的同一样东西、它又来自公共目录，下面会把 sharedWork 改成 true（见 findSameThing）
  let sharedWork = current?.workId ? !current.workOwned : false;
  let sharedEdition = current?.editionId ? !current.editionOwned : false;

  // 事务里写入时要用的中间结果
  let workId = current?.workId ?? null;
  let editionId = current?.editionId ?? null;
  let title = payload.title;
  if (sharedWork && current?.workTitle) title = current.workTitle;
  let format: Format | undefined;
  let workAttributes: Attributes = {};
  let editionAttributes: Attributes = {};
  const fieldErrors: Record<string, string> = {};

  // 选用了已有版本时，作品和版本都是现成的，不校验也不改写这两层。
  // 在已有作品下新增版本时，作品是现成的，只处理版本。
  // 引用公共目录里的作品或版本时也一样：它们不归这个空间，不能改。
  // 下面要是找到了已经录过的同一样东西，这两项还会变（见 findSameThing）
  let handlesEdition = template.hasEdition && mode !== EXISTING && !sharedEdition;
  let handlesWork = template.hasEdition && (mode === NEW || (mode === EDIT && !sharedWork));

  if (template.hasEdition) {
    if (mode === EXISTING) {
      const [row] = await db
        .select({ edition: editions, work: works })
        .from(editions)
        .innerJoin(works, eq(editions.workId, works.id))
        .where(
          and(
            eq(editions.id, payload.editionId!),
            visibleToSpace(spaceId),
            editionVisibleToSpace(spaceId),
          ),
        )
        .limit(1);
      if (!row) return fail("选中的版本不存在了，请刷新页面重试");
      // 作品按模板记，几个类别可以共用一个模板，所以比的是模板
      if (row.work.templateId !== template.id) {
        return fail("选中的版本不属于这个类别");
      }
      workId = row.work.id;
      editionId = row.edition.id;
      title = row.work.title;
      // 选中的版本可能来自公共目录，那就不能动它的封面
      sharedEdition = row.edition.ownerSpaceId !== spaceId;
      format = isFormat(row.edition.attributes.format)
        ? row.edition.attributes.format
        : undefined;
    } else if (sharedEdition) {
      // 引用的是公共目录里的版本：形态跟着库里已有的走，版本本身不动
      format = current?.editionFormat ?? undefined;
    } else {
      if (mode === UNDER_WORK) {
        const [work] = await db
          .select()
          .from(works)
          .where(and(eq(works.id, payload.workId!), visibleToSpace(spaceId)))
          .limit(1);
        if (!work) return fail("你选的那个已经不在了，请刷新页面重试");
        if (work.templateId !== template.id) {
          return fail("你选的不属于这个类别");
        }
        // 标题跟着已有的作品走，版本等下新建
        workId = work.id;
        editionId = null;
        title = work.title;
      }

      if (handlesWork) {
        const workLayer = parseLayer(payload.work, template, "work");
        if (workLayer.ok) workAttributes = workLayer.value;
        else mergeErrors(fieldErrors, "work", workLayer.errors);
      }

      const editionLayer = parseLayer(payload.edition, template, "edition");
      if (editionLayer.ok) editionAttributes = editionLayer.value;
      else mergeErrors(fieldErrors, "edition", editionLayer.errors);
      format = isFormat(editionAttributes.format) ? editionAttributes.format : undefined;
      if (template.hasFormat && !format) {
        fieldErrors["edition.format"] ??= "请选择实体还是数字";
      }
    }
  }

  // ---------- 要新建作品的：这样东西可能已经录过 ----------
  // 作品用户看不见，录重了也没法收拾，所以要新建作品时由系统按规矩先找一遍已有的（见 same-thing.ts），找到了就归到它下面：
  // 标题和基本信息以已有的为准，自己录的只把空着的补上（fillIn）；
  // 填的版本资料和它名下某个版本一模一样时，直接用那个版本，不然在它下面建一个新版本
  let fillIn: Attributes | null = null;
  if (handlesWork && workId === null && Object.keys(fieldErrors).length === 0) {
    const found = await findSameThing(
      spaceId,
      template,
      { title, attributes: workAttributes },
      editionAttributes,
    );
    if (found) {
      workId = found.workId;
      title = found.title;
      sharedWork = !found.owned;
      handlesWork = false;
      if (found.editionId) {
        // 和已有的版本一模一样：当它是选用了现成的版本，作品和版本都不改
        editionId = found.editionId;
        sharedEdition = !found.editionOwned;
        handlesEdition = false;
        format = found.editionFormat ?? undefined;
      } else if (found.owned) {
        fillIn = fillBlanks(template, found.attributes, workAttributes);
      }
    }
  }

  // ---------- 藏品层 ----------
  const itemLayer = parseLayer(payload.item, template, "item", format);
  if (!itemLayer.ok) mergeErrors(fieldErrors, "item", itemLayer.errors);

  // ---------- 关联作品 ----------
  // 关联是作品的属性，只有在新建作品和修改作品时才按提交的清单改。
  // 归到自己录的已有作品下时，新填的关联只往上加（见写入的那一段）。
  const relations = handlesWork || fillIn !== null ? (payload.relations ?? []) : [];
  if (relations.length > 0) {
    const ids = [...new Set(relations.map((relation) => relation.toWorkId))];
    const found = await db
      .select({ id: works.id })
      .from(works)
      .where(and(inArray(works.id, ids), visibleToSpace(spaceId)));
    if (found.length !== ids.length) {
      return fail("要关联的那个已经不在了，请刷新页面重试");
    }
    if (workId && ids.includes(workId)) return fail("不能关联到它自己");
  }

  // ---------- 照片 ----------
  // 数字版没有照片，上传的图是版本的官方封面。
  const digital = format === "digital";
  let photos: PhotoInput[] = digital ? [] : payload.photos;
  if (photos.length > 0 && photos.filter((photo) => photo.isCover).length !== 1) {
    // 没指定主图，或者指定了不止一张，都用第一张
    photos = photos.map((photo, index) => ({ ...photo, isCover: index === 0 }));
  }
  // 选用已有版本时，只有真的传了新封面才去改它，否则保持原样。
  // 公共目录里的版本的封面不能换。
  // handlesEdition：版本是这次新建的，或者是修改自己录的版本；选用了现成的版本（包括归过去时和已有的版本一模一样）时不碰它的封面
  const coverMediaId =
    digital && !sharedEdition && (payload.editionCoverMediaId || handlesEdition)
      ? (payload.editionCoverMediaId ?? null)
      : undefined;

  const mediaIds = photos.map((photo) => photo.mediaId);
  if (coverMediaId) mediaIds.push(coverMediaId);
  if ((await countOwnedMedia(spaceId, mediaIds, current)) !== new Set(mediaIds).size) {
    return fail("有照片没有上传成功，请删掉它重新上传");
  }

  // ---------- 盒子 ----------
  // 每件藏品都要在一个盒子里
  const areaId = payload.areaId ?? null;
  if (!areaId) {
    fieldErrors.areaId ??= "要放进一个盒子";
  } else {
    const [area] = await db
      .select({ id: areas.id })
      .from(areas)
      .where(and(eq(areas.id, areaId), eq(areas.spaceId, spaceId)))
      .limit(1);
    if (!area) fieldErrors.areaId ??= "选中的盒子不存在了，请刷新页面重试";
  }

  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };

  // ---------- 写入 ----------
  const itemId = current?.itemId ?? randomUUID();
  await db.transaction(async (tx) => {
    if (handlesWork) {
      if (workId) {
        await tx
          .update(works)
          .set({ title, attributes: workAttributes })
          .where(eq(works.id, workId));
        // 同一个作品下的其他藏品，标题跟着改
        const sameWork = tx
          .select({ id: editions.id })
          .from(editions)
          .where(eq(editions.workId, workId));
        await tx
          .update(items)
          .set({ title })
          .where(and(inArray(items.editionId, sameWork), ne(items.id, itemId)));
      } else {
        const [created] = await tx
          .insert(works)
          .values({
            ownerSpaceId: spaceId,
            title,
            // 作品认的是模板，这样“画册”里新建的书在“书籍”里也搜得到
            templateId: template.id,
            attributes: workAttributes,
          })
          .returning({ id: works.id });
        workId = created.id;
      }

      // 让这个作品指向别人的关系和提交的清单一致
      await tx.delete(workRelations).where(eq(workRelations.fromWorkId, workId!));
      if (relations.length > 0) {
        await tx.insert(workRelations).values(
          relations.map((relation) => ({
            fromWorkId: workId!,
            toWorkId: relation.toWorkId,
            type: relation.type,
          })),
        );
      }
    } else if (workId && fillIn) {
      // 归到了自己录的已有作品下：标题不变，基本信息以原有的为准，只把空着的补上（见 findSameThing）
      await tx.update(works).set({ attributes: fillIn }).where(eq(works.id, workId));
      // 新填的关联只往上加，原来有的不动
      if (relations.length > 0) {
        await tx
          .insert(workRelations)
          .values(
            relations.map((relation) => ({
              fromWorkId: workId!,
              toWorkId: relation.toWorkId,
              type: relation.type,
            })),
          )
          .onConflictDoNothing();
      }
    }

    if (handlesEdition) {
      if (editionId) {
        await tx
          .update(editions)
          .set({ attributes: editionAttributes })
          .where(eq(editions.id, editionId));
      } else {
        const [created] = await tx
          .insert(editions)
          .values({ workId: workId!, ownerSpaceId: spaceId, attributes: editionAttributes })
          .returning({ id: editions.id });
        editionId = created.id;
      }
    }

    // 每个模板都有的默认字段：名称、两个日期、备注，都记在藏品自己身上
    const common = {
      title,
      acquiredAt: payload.acquiredAt ?? null,
      lostAt: payload.lostAt ?? null,
      notes: payload.notes ?? null,
      areaId,
    };

    if (current) {
      await tx
        .update(items)
        .set({
          ...common,
          category: target.id,
          editionId,
          attributes: itemLayer.ok ? itemLayer.value : {},
        })
        .where(eq(items.id, current.itemId));
    } else {
      await tx.insert(items).values({
        id: itemId,
        spaceId,
        category: target.id,
        editionId,
        attributes: itemLayer.ok ? itemLayer.value : {},
        ...common,
      });
    }

    if (tagNames) await setItemTags(tx, spaceId, itemId, tagNames);

    // 新放进一个盒子，或者换了一个：排到那个盒子的最后。盒子没变的话位置不动。
    // SET 的左边不能带表名，所以直接写列名。
    if (areaId && areaId !== current?.areaId) {
      await tx.execute(sql`update ${items}
        set ${sql.identifier(items.position.name)} = (
          select coalesce(max(${items.position}), -1) + 1 from ${items}
          where ${items.areaId} = ${areaId} and ${items.id} <> ${itemId}
        )
        where ${items.id} = ${itemId}`);
    }
  });

  // 图片要读写磁盘，放在事务提交之后
  await attachPhotos(itemId, photos);
  if (digital && editionId && coverMediaId !== undefined) {
    await setEditionCover(editionId, coverMediaId);
  }
  // 标签没有了藏品在用就删掉
  if (tagNames) await pruneUnusedTags(spaceId);

  return { ok: true, id: itemId };
}

/**
 * 这些图片里有几个是可以用的：都在、都属于这个空间，而且没有被别的藏品或版本占用。
 * 修改时，本来就属于这个藏品或这个版本的图片也算数。
 */
async function countOwnedMedia(spaceId: string, ids: string[], current: Current | null) {
  if (ids.length === 0) return 0;
  const rows = await db
    .select({ id: media.id })
    .from(media)
    .where(
      and(
        inArray(media.id, ids),
        eq(media.spaceId, spaceId),
        current
          ? or(isNull(media.itemId), eq(media.itemId, current.itemId))
          : isNull(media.itemId),
        current?.editionId
          ? or(isNull(media.editionId), eq(media.editionId, current.editionId))
          : isNull(media.editionId),
      ),
    );
  return rows.length;
}
