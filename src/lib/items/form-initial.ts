import { sourceOf } from "@/lib/items/source";
import { FREE_CATEGORY_ID } from "@/lib/categories/model";
import {
  RELATION_TYPE_IDS,
  type RelationType,
} from "@/lib/templates/registry";
import {
  initialForNew,
  type FormInitial,
  type FormNotice,
} from "@/components/item-form/form-state";
import type { EditionLookup, ItemDetail, WorkLookup } from "./queries";

const isRelationType = (value: string): value is RelationType =>
  (RELATION_TYPE_IDS as readonly string[]).includes(value);

/** 把一个藏品现在的数据整理成编辑表单的初始内容。 */
export function initialFromDetail(detail: ItemDetail): FormInitial {
  const { item, work, edition } = detail;
  return {
    id: item.id,
    category: item.category,
    mode: "edit",
    title: item.title,
    editionId: edition?.id,
    workId: work?.id,
    work: work?.attributes ?? {},
    workChineseName: work?.chineseName ?? null,
    workAliases: work?.aliases ?? [],
    edition: edition?.attributes ?? {},
    item: item.attributes,
    tags: detail.tags.map((tag) => tag.name),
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
    // 作品卡上的图：作品的图，没有时用这个版本的封面
    coverMediaId: detail.workCover?.id ?? detail.editionCover?.id ?? null,
    // 作品和版本的来源：目录的只能引用，不能改；自己的能改
    workSource: sourceOf(work?.ownerSpaceId),
    editionSource: sourceOf(edition?.ownerSpaceId),
    areaId: detail.item.areaId ?? undefined,
    common: {
      acquiredAt: item.acquiredAt ?? "",
      lostAt: item.lostAt ?? "",
      notes: item.notes ?? "",
    },
  };
}

// 已经拍好的照片跟着网址过来，第一张当主图
const pendingPhotos = (photoIds: string[]): FormInitial["photos"] =>
  photoIds.map((mediaId, index) => ({ mediaId, isCover: index === 0 }));

/**
 * 从添加页搜到了一个现成的版本，带着它进表单：作品和版本都是现成的，只要填自己这一份。
 * category 是进表单后选中的类别，由调用方按这个版本的模板挑好（见 categoryForTemplate）。
 */
export function initialFromEdition(
  edition: EditionLookup,
  category: string,
  photoIds: string[] = [],
): FormInitial {
  return {
    category,
    mode: "existing",
    title: edition.workTitle,
    editionId: edition.editionId,
    workId: edition.workId,
    work: edition.workAttributes,
    workChineseName: edition.workChineseName,
    workAliases: edition.workAliases,
    edition: edition.editionAttributes,
    item: {},
    tags: [],
    relations: [],
    photos: pendingPhotos(photoIds),
    coverMediaId: edition.coverMediaId,
    versionCount: edition.siblings,
    workCoverMediaId: edition.workCoverMediaId,
    // 封面：目录里的版本带着封面时只能看；自己填的数字版原来就有封面时能换，没换的话保存时原样带回去
    editionCoverMediaId:
      edition.source === "catalog"
        ? (edition.coverMediaId ?? undefined)
        : (edition.ownCoverMediaId ?? undefined),
    workSource: edition.workSource,
    editionSource: edition.source,
    existingUse:
      edition.itemCount > 0
        ? { count: edition.itemCount, itemId: edition.latestItemId }
        : undefined,
    common: {},
  };
}

/**
 * 从添加页搜到了一个现成的作品。它有好几个版本时，表单先让人挑是哪一个
 * （editions 是排好序的，页面已经读好了，表单一出来就是卡片）。
 * 只有一个版本的作品不会从这儿进来：联想里点的就是那个版本本身（见 initialFromEdition）。
 */
export function initialFromWork(
  work: WorkLookup,
  category: string,
  photoIds: string[] = [],
  editions: EditionLookup[] = [],
): FormInitial {
  const choosing = work.editionCount > 1;
  return {
    category,
    mode: choosing ? "pickVersion" : "underWork",
    title: work.title,
    workId: work.workId,
    // 作品的信息只用来显示，不能改
    work: work.attributes,
    workChineseName: work.chineseName,
    workAliases: work.aliases,
    edition: {},
    item: {},
    tags: [],
    relations: [],
    photos: pendingPhotos(photoIds),
    coverMediaId: work.coverMediaId,
    workSource: work.source,
    versionCount: work.editionCount,
    workCoverMediaId: work.coverMediaId,
    editions,
    common: {},
  };
}

/** 扫到了条码、可是没有现成的版本能用时，表单从哪儿开始、顶上提示一句什么。 */
export interface CodeStart {
  initial: FormInitial;
  notice: FormNotice;
}

/**
 * 扫到了条码，但没对上现成的版本：起一张空表单，把条码先记在藏品上。
 * 是 ISBN 就从能扫 ISBN 的那个类别开始填（书籍），ISBN 已经放在版本上；
 * 别的从自由添加开始，条码记在藏品的“条码”一栏，之后选了唱片或者游戏，它会挪进版本的“条码”一栏。
 */
export function initialFromCode(
  code: string,
  isbn: string | null,
  // 没查到的原因：nowhere 问过了也没有；blocked 豆瓣拒绝了；skipped 没去问
  why: "nowhere" | "blocked" | "skipped",
  // 条码记在 ISBN 上的那个类别（书籍）的编号。它被藏起来了、或者没有时是 undefined
  bookCategory: string | undefined,
  photoIds: string[] = [],
): CodeStart {
  const kept = "下次再扫到同一个码就能认出来。";
  if (isbn && bookCategory) {
    return {
      initial: { ...initialForNew(bookCategory, photoIds), edition: { format: "physical", isbn } },
      notice: {
        text:
          why === "blocked"
            ? "豆瓣暂时拒绝了访问，多半是刚才查得太多。过几个小时再扫一次就能认出来；现在可以先手动填，ISBN 已经记下了。"
            : why === "skipped"
              ? "目录里没有这个 ISBN，起个名字就能存。ISBN 已经记下了，" + kept
              : "目录里没有这个 ISBN，豆瓣上也没找到。起个名字就能存，ISBN 已经记下了，" + kept,
      },
    };
  }
  return {
    initial: { ...initialForNew(FREE_CATEGORY_ID, photoIds), item: { barcode: code } },
    notice: {
      text: `没查到这个条码。是唱片或者游戏的话选一下类别，条码会放进版本的“条码”一栏；别的就记在这件藏品的“条码”上。${kept}`,
    },
  };
}
