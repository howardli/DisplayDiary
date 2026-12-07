import "server-only";
// 保存的第三步：把剩下的几样核一遍：藏品层的字段、要关联的作品、照片、盒子。有不对的就回给表单，什么都不写。
// 只能在服务器端使用。
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { areas, media, works } from "../../../db/schema.ts";
import { mergeErrors, parseLayer } from "../../templates/validation.ts";
import { visibleToSpace } from "../queries/sql.ts";
import { newEditionOf, ownEditionOf, type SaveRefusal, type Saving } from "./context.ts";

export async function validate(saving: Saving): Promise<SaveRefusal | null> {
  const { spaceId, payload, template, fieldErrors } = saving;

  // ---------- 藏品层 ----------
  const itemLayer = parseLayer(payload.item, template, "item", saving.format);
  if (!itemLayer.ok) mergeErrors(fieldErrors, "item", itemLayer.errors);
  saving.itemAttributes = itemLayer.ok ? itemLayer.value : {};

  // ---------- 关联作品 ----------
  // 关联是作品的属性。表单里出了关联的编辑器时才带清单来，带了才按它改。
  // 归到自己录的已有作品下时，新填的关联只往上加（见 write.ts）。
  const relations = payload.relations;
  if (relations && relations.length > 0) {
    const ids = [...new Set(relations.map((relation) => relation.toWorkId))];
    const found = await db
      .select({ id: works.id })
      .from(works)
      .where(and(inArray(works.id, ids), visibleToSpace(spaceId)));
    if (found.length !== ids.length) {
      return { ok: false, error: "要关联的那个已经不在了，请刷新页面重试" };
    }
    if (saving.workId && ids.includes(saving.workId)) {
      return { ok: false, error: "不能关联到它自己" };
    }
  }

  // ---------- 照片 ----------
  // 数字版没有照片，上传的图是版本的官方封面。
  const digital = saving.format === "digital";
  let photos = digital ? [] : payload.photos;
  if (photos.length > 0 && photos.filter((photo) => photo.isCover).length !== 1) {
    // 没指定主图，或者指定了不止一张，都用第一张
    photos = photos.map((photo, index) => ({ ...photo, isCover: index === 0 }));
  }
  // 版本的封面只有数字版有，而且只有自己的版本能换：新建时按传的来，更新时也是（没传就是不要封面了）。
  // 目录里的版本不能换封面；用的是现成的版本时，没传就保持原样
  saving.coverMediaId =
    digital && (newEditionOf(saving) || ownEditionOf(saving))
      ? (payload.editionCoverMediaId ?? null)
      : undefined;

  const mediaIds = photos.map((photo) => photo.mediaId);
  if (saving.coverMediaId) mediaIds.push(saving.coverMediaId);
  // 封面原来就挂在这个版本上时也算数：选了自己填过的数字版、没换封面，原样带回来的就是它
  const coverEditionId =
    newEditionOf(saving) || ownEditionOf(saving) ? saving.editionId : null;
  if (
    (await countOwnedMedia(spaceId, mediaIds, saving.current?.itemId ?? null, coverEditionId)) !==
    new Set(mediaIds).size
  ) {
    return { ok: false, error: "有照片没有上传成功，请删掉它重新上传" };
  }

  // ---------- 盒子 ----------
  // 每件藏品都要在一个盒子里
  const areaId = payload.areaId ?? null;
  saving.areaId = areaId;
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

  saving.photos = photos;
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return null;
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
