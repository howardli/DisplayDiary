// 保存藏品：新建或者修改。只能在服务器端使用。
"use server-only";
import { randomUUID } from "node:crypto";
import { and, count, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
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
import { attachPhotos, deleteMediaFiles, setEditionCover } from "@/lib/media/queries";
import type { ItemPayload } from "./payload";
import { findSameEdition, findSameThing } from "./queries";
import { fillBlanks } from "./same-thing";
import type { SaveNote } from "./save-note";

// note：保存时系统替人做了什么（认了亲、用的是已有的版本），保存完了要在页面上说一声，见 save-note.ts
export type SaveResult =
  | { ok: true; id: string; note?: SaveNote }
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

/**
 * 保存一个藏品。
 *
 * 藏品挂着版本，版本挂在作品下。每一样作品、每一个版本都有自己的来源：公共目录里的只能引用，
 * 归这个空间的能改（见 src/lib/items/source.ts）。这里能不能动一层资料只看它归不归这个空间，不看是从哪儿进到表单的。
 *
 * 新建时分三种情况，由表单传来的编号决定：
 * - 带 editionId：选了现成的版本；
 * - 带 workId：在已有的作品下自己填一个版本。填的资料和它名下某个版本一模一样时直接用那个，不再建一个重复的；
 * - 都没有：新建作品和版本。这时先找找这样东西录过没有（见 same-thing.ts）：作品用户看不见，录重了也没法收拾，
 *   所以由系统归到已有的作品下，找不到才真的新建。
 *
 * 选了现成的版本：目录里的版本作品和版本都不动，只填藏品这一层；自己填过的版本照常按提交的内容更新。
 *
 * 带 id 时是修改：藏品、它挂着的作品和版本按提交的内容更新，目录里的原样不动。
 * 带的版本和原来的不一样，就是换到了别的版本上（见编辑页的“换成别的版本”）；原来的版本是自己填的、
 * 换走以后没有藏品在用了，一并删掉。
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
    if (!row) return fail("选中的版本不存在了，请刷新页面重试");
    // 作品按模板记，几个类别可以共用一个模板，所以比的是模板
    if (row.work.templateId !== template.id) {
      return fail("选中的版本不属于这个类别");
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
    if (!work) return fail("你选的那个已经不在了，请刷新页面重试");
    if (work.templateId !== template.id) {
      return fail("你选的不属于这个类别");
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

  // ---------- 版本这一层 ----------
  let format: Format | undefined = storedFormat ?? undefined;
  let workAttributes: Attributes = {};
  let editionAttributes: Attributes = {};
  const fieldErrors: Record<string, string> = {};
  // 这次用的是名下已有的版本（填的和它一模一样）：版本这一层不动，封面也不动
  let reused = false;
  // 保存完了要在页面上说一声的
  let note: SaveNote | undefined;

  // 版本还没有就是新建一个自己的：在已有的作品下自己填的，手填新建的，把旧藏品改成标品的，都在这里。
  // 在已有的作品下自己填的先看看它名下有没有资料一模一样的版本：有就用那个，不再建一个重复的
  if (template.hasEdition && editionId === null) {
    const editionLayer = parseLayer(payload.edition, template, "edition");
    if (editionLayer.ok) editionAttributes = editionLayer.value;
    else mergeErrors(fieldErrors, "edition", editionLayer.errors);
    format = isFormat(editionAttributes.format) ? editionAttributes.format : undefined;
    if (template.hasFormat && !format) {
      fieldErrors["edition.format"] ??= "请选择实体还是数字";
    }

    if (workId !== null && Object.keys(fieldErrors).length === 0) {
      const same = await findSameEdition(spaceId, workId, editionAttributes);
      if (same) {
        // 和已有的版本一模一样：当它是选用了现成的版本，这一层不改
        editionId = same.editionId;
        editionOwned = same.owned;
        format = same.format ?? undefined;
        reused = true;
        note = "reused";
      }
    }
  } else if (template.hasEdition && editionOwned) {
    // 自己填过的版本：按提交的内容更新。目录里的版本只能引用，不动它
    const editionLayer = parseLayer(payload.edition, template, "edition");
    if (editionLayer.ok) editionAttributes = editionLayer.value;
    else mergeErrors(fieldErrors, "edition", editionLayer.errors);
    // 提交的里没带形态时留着原来的：以前录的、没带形态的版本不选形态也能存
    if (!isFormat(editionAttributes.format) && storedFormat) {
      editionAttributes = { ...editionAttributes, format: storedFormat };
    }
    format = isFormat(editionAttributes.format) ? editionAttributes.format : undefined;
  }

  // ---------- 作品这一层 ----------
  // 作品还没有就是新建。已经选定的是自己录的作品时也按提交的内容改；目录里的作品不动。
  // 手填的认出了已有的作品时会归过去，那时就不归这里新建了（见下面）
  let handlesWork = template.hasEdition && (workId === null || workOwned);
  if (handlesWork) {
    const workLayer = parseLayer(payload.work, template, "work");
    if (workLayer.ok) workAttributes = workLayer.value;
    else mergeErrors(fieldErrors, "work", workLayer.errors);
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
      workOwned = found.owned;
      handlesWork = false;
      // 归到了已有的作品下：说一声，不然填的人不知道名字被换成了已有的写法
      note = "adopted";
      if (found.editionId) {
        // 和已有的版本一模一样：当它是选用了现成的版本，作品和版本都不改
        editionId = found.editionId;
        editionOwned = found.editionOwned;
        format = found.editionFormat ?? undefined;
        reused = true;
      } else if (found.owned) {
        fillIn = fillBlanks(template, found.attributes, workAttributes);
      }
    }
  }

  const newEdition = template.hasEdition && editionId === null;
  // 自己填的版本按提交的内容更新。选来选去用的是同一个现成的版本时不改它
  const ownEdition = template.hasEdition && editionId !== null && editionOwned && !reused;

  // ---------- 藏品层 ----------
  const itemLayer = parseLayer(payload.item, template, "item", format);
  if (!itemLayer.ok) mergeErrors(fieldErrors, "item", itemLayer.errors);

  // ---------- 关联作品 ----------
  // 关联是作品的属性。表单里出了关联的编辑器时才带清单来（新建作品和修改自己录的作品时，见 item-form.tsx），
  // 带了才按它改。归到自己录的已有作品下时，新填的关联只往上加（见写入的那一段）。
  const relations = payload.relations;
  if (relations && relations.length > 0) {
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
  // 版本的封面只有数字版有，而且只有自己的版本能换：新建时按传的来，更新时也是（没传就是不要封面了）。
  // 目录里的版本不能换封面；用的是现成的版本时，没传就保持原样
  const coverMediaId =
    digital && (newEdition || ownEdition) ? (payload.editionCoverMediaId ?? null) : undefined;

  const mediaIds = photos.map((photo) => photo.mediaId);
  if (coverMediaId) mediaIds.push(coverMediaId);
  // 封面原来就挂在这个版本上时也算数：选了自己填过的数字版、没换封面，原样带回来的就是它
  const coverEditionId = newEdition || ownEdition ? editionId : null;
  if (
    (await countOwnedMedia(spaceId, mediaIds, current?.itemId ?? null, coverEditionId)) !==
    new Set(mediaIds).size
  ) {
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
  // 修改时：原来挂着的版本和作品。换走了以后要看看它们还剩不剩藏品
  const previousEditionId = current?.editionId ?? null;
  const previousEditionOwned = current?.editionOwned ?? false;
  const previousWorkId = current?.workId ?? null;
  const previousWorkOwned = current?.workOwned ?? false;
  // 换走的版本没人用了，它的封面要删：数据库里的记录在事务里删，文件等提交之后删
  const doomed: Pick<
    typeof media.$inferSelect,
    "id" | "originalKey" | "mediumKey" | "thumbKey"
  >[] = [];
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

      // 让这个作品指向别人的关系和提交的清单一致。没带清单来就不动
      if (relations) {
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
      }
    } else if (workId && fillIn) {
      // 归到了自己录的已有作品下：标题不变，基本信息以原有的为准，只把空着的补上（见 findSameThing）
      await tx.update(works).set({ attributes: fillIn }).where(eq(works.id, workId));
      // 新填的关联只往上加，原来有的不动
      if (relations?.length) {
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

    if (newEdition) {
      const [created] = await tx
        .insert(editions)
        .values({ workId: workId!, ownerSpaceId: spaceId, attributes: editionAttributes })
        .returning({ id: editions.id });
      editionId = created.id;
    } else if (ownEdition) {
      await tx
        .update(editions)
        .set({ attributes: editionAttributes })
        .where(eq(editions.id, editionId!));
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

    // 修改时换到了别的版本上：原来的版本是自己填的、现在没有藏品在用了，一并删掉，它挂着的作品也是。
    // 目录里的版本和作品不归这个空间，留着给别人引用
    if (previousEditionId && previousEditionId !== editionId && previousEditionOwned) {
      const [using] = await tx
        .select({ total: count() })
        .from(items)
        .where(eq(items.editionId, previousEditionId));
      if ((using?.total ?? 0) === 0) {
        doomed.push(
          ...(await tx
            .select({
              id: media.id,
              originalKey: media.originalKey,
              mediumKey: media.mediumKey,
              thumbKey: media.thumbKey,
            })
            .from(media)
            .where(eq(media.editionId, previousEditionId))),
        );
        await tx.delete(editions).where(eq(editions.id, previousEditionId));

        // 作品归这个空间、而且已经没有版本了才删。作品之间的关系会跟着作品一起级联删除。
        if (previousWorkOwned && previousWorkId !== null && previousWorkId !== workId) {
          const [left] = await tx
            .select({ total: count() })
            .from(editions)
            .where(eq(editions.workId, previousWorkId));
          if ((left?.total ?? 0) === 0) {
            await tx
              .delete(works)
              .where(and(eq(works.id, previousWorkId), eq(works.ownerSpaceId, spaceId)));
          }
        }
      }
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
  if (doomed.length > 0) await deleteMediaFiles(doomed);
  // 标签没有了藏品在用就删掉
  if (tagNames) await pruneUnusedTags(spaceId);

  return { ok: true, id: itemId, note };
}

/**
 * 这些图片里有几个是可以用的：都在、都属于这个空间，而且没有被别的藏品或版本占用。
 * 修改时，本来就属于这个藏品或这个版本的图片也算数；editionId 是这次挂着自己填的版本的封面时那个版本的编号。
 */
async function countOwnedMedia(
  spaceId: string,
  ids: string[],
  itemId: string | null,
  editionId: string | null,
) {
  if (ids.length === 0) return 0;
  const rows = await db
    .select({ id: media.id })
    .from(media)
    .where(
      and(
        inArray(media.id, ids),
        eq(media.spaceId, spaceId),
        itemId ? or(isNull(media.itemId), eq(media.itemId, itemId)) : isNull(media.itemId),
        editionId
          ? or(isNull(media.editionId), eq(media.editionId, editionId))
          : isNull(media.editionId),
      ),
    );
  return rows.length;
}
