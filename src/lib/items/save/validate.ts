import "server-only";
// 保存的第三步：把剩下的几样核一遍：藏品层的字段（含形态）、要关联的作品、照片、盒子。有不对的就回给表单，什么都不写。
// 只能在服务器端使用。
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import { areas, media, works } from "../../../db/schema.ts";
import { visibleToSpace } from "../queries/sql.ts";
import type { SaveRefusal, Saving } from "./context.ts";
import { normalizeItemPhotos, parseItemLayerForSave } from "./rules.ts";

export async function validate(saving: Saving): Promise<SaveRefusal | null> {
  const { spaceId, payload, template, fieldErrors } = saving;

  // ---------- 藏品层 ----------
  const itemLayer = parseItemLayerForSave({
    rawItem: payload.item,
    template,
    fieldErrors,
  });
  saving.itemAttributes = itemLayer.attributes;

  // ---------- 关联作品 ----------
  // 关联是作品的属性。表单里出了关联的编辑器时才带清单来，带了才按它改：
  // 新建作品和修改自己录的作品时有编辑器；选的是已有的作品时没有，那一层不动。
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
  // 没指定主图或指定多张时默认第一张为主图（见 rules.ts）。无论实体还是数字，照片都挂在藏品自己身上。
  const photos = normalizeItemPhotos(payload.photos);
  const mediaIds = photos.map((photo) => photo.mediaId);
  if (
    (await countOwnedMedia(spaceId, mediaIds, saving.current?.itemId ?? null)) !==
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
 * 修改时，本来就属于这个藏品的图片也算数。
 */
async function countOwnedMedia(
  spaceId: string,
  ids: string[],
  itemId: string | null,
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
        isNull(media.editionId),
      ),
    );
  return rows.length;
}
