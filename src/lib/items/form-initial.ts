import {
  RELATION_TYPE_IDS,
  type CategoryId,
  type RelationType,
} from "@/lib/categories/registry";
import {
  fromMinorUnits,
  type FormInitial,
} from "@/components/item-form/form-state";
import type { ItemDetail } from "./queries";

const isRelationType = (value: string): value is RelationType =>
  (RELATION_TYPE_IDS as readonly string[]).includes(value);

/** 把一个藏品现在的数据整理成编辑表单的初始内容。 */
export function initialFromDetail(detail: ItemDetail): FormInitial {
  const { item, work, edition } = detail;
  return {
    id: item.id,
    category: item.category as CategoryId,
    mode: "edit",
    title: item.title,
    editionId: edition?.id,
    workId: work?.id,
    work: work?.attributes ?? {},
    edition: edition?.attributes ?? {},
    item: item.attributes,
    relations: detail.outgoing.flatMap((relation) =>
      isRelationType(relation.type)
        ? [{ type: relation.type, toWorkId: relation.workId, toWorkTitle: relation.title }]
        : [],
    ),
    photos: detail.photos.map((photo) => ({
      mediaId: photo.id,
      isCover: photo.isCover,
    })),
    editionCoverMediaId: detail.editionCover?.id,
    // 作品和版本来自公共目录时不归这个空间，表单里只能看，不能改
    sharedWork: work !== null && work.ownerSpaceId === null,
    sharedEdition: edition !== null && edition.ownerSpaceId === null,
    areaId: detail.item.areaId ?? undefined,
    common: {
      acquiredAt: item.acquiredAt ?? "",
      price: item.price === null ? "" : fromMinorUnits(item.price, item.currency),
      currency: item.currency,
      source: item.source ?? "",
      location: item.location ?? "",
      notes: item.notes ?? "",
    },
  };
}
