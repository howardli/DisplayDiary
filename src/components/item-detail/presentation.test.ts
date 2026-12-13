import { describe, expect, it } from "vitest";
import { SLOT } from "@/lib/images/layout";
import type { ItemDetail } from "@/lib/items/types";
import { FREE_TEMPLATE } from "@/lib/templates/built-in";
import type { TemplateInfo } from "@/lib/templates/model";
import { galleryImages, itemPresentation, itemSummary, previewImage } from "./presentation";

// 一行图片记录。originalKey 和 mediumKey 是同一个文件的（originalIsMedium）说明没有单独存原图
type Image = ItemDetail["photos"][number];
const image = (id: string, extra: Partial<Image> = {}): Image => ({
  id,
  spaceId: "space",
  itemId: null,
  editionId: null,
  isCover: false,
  sortOrder: 0,
  width: 600,
  height: 800,
  originalKey: `${id}-original`,
  originalMime: "image/jpeg",
  cardKey: `${id}-card`,
  mediumKey: `${id}-medium`,
  thumbKey: `${id}-thumb`,
  bytes: 100,
  sourceUrl: null,
  createdAt: new Date(0),
  ...extra,
});

const time = new Date(0);
// 一本从目录里选的书，没有照片
const detail = (patch: Partial<ItemDetail> = {}): ItemDetail => ({
  item: {
    id: "item-1",
    spaceId: "space",
    category: "book",
    title: "三体",
    editionId: "edition-1",
    attributes: { format: "physical" },
    areaId: null,
    position: 0,
    acquiredAt: null,
    lostAt: null,
    notes: null,
    parentItemId: null,
    createdAt: time,
    updatedAt: time,
  },
  category: { id: "book", name: "书籍", templateId: "book", hidden: false },
  edition: {
    id: "edition-1",
    workId: "work-1",
    ownerSpaceId: null,
    attributes: {},
    createdAt: time,
    updatedAt: time,
  },
  work: {
    id: "work-1",
    ownerSpaceId: null,
    title: "三体",
    templateId: "book",
    attributes: {},
    chineseName: null,
    aliases: ["The Three-Body Problem"],
    aliasesCheckedAt: null,
    popularity: null,
    createdAt: time,
    updatedAt: time,
  },
  mergeCandidates: [],
  photos: [],
  tags: [],
  editionCover: null,
  workCover: null,
  area: null,
  areaPath: [],
  outgoing: [],
  incoming: [],
  editionUseCount: 1,
  ...patch,
});

// 自由添加的一件：没有类别、版本、作品
const free = (): ItemDetail =>
  detail({
    category: null,
    edition: null,
    work: null,
    item: { ...detail().item, editionId: null, category: "other", attributes: {} },
  });

const book: TemplateInfo = {
  id: "book",
  name: "书籍",
  builtIn: true,
  hasFormat: true,
  fields: [],
  suggestedTags: [],
};

describe("一件藏品在详情页上怎么摆", () => {
  it("所在的类别用书籍模板：按它读字段，画框是书的形状，版本的形态也带上", () => {
    const { template, slot, format } = itemPresentation(detail(), [book]);
    expect(template.id).toBe("book");
    expect(slot).toBe(SLOT.book);
    expect(format).toBe("physical");
  });

  it("自由添加的没有类别和模板：按 FREE_TEMPLATE 走，画框是默认的形状，没有形态", () => {
    const { template, slot, format } = itemPresentation(free(), []);
    expect(template).toBe(FREE_TEMPLATE);
    expect(slot).toBe(SLOT.default);
    expect(format).toBeNull();
  });
});

describe("相册里从哪一张起", () => {
  const first = image("photo-1", { itemId: "item-1" });
  const second = image("photo-2", { itemId: "item-1" });

  it("有照片时是全部照片，按顺序", () => {
    const cover = image("cover", { editionId: "edition-1" });
    expect(galleryImages(detail({ photos: [first, second], editionCover: cover })).map((photo) => photo.id)).toEqual([
      "photo-1",
      "photo-2",
    ]);
  });

  it("一张照片都没有时是版本的封面，版本没有再用作品的", () => {
    const editionCover = image("edition-cover", { editionId: "edition-1" });
    const workCover = image("work-cover", { editionId: "edition-0" });
    const ids = (value: ItemDetail) => galleryImages(value).map((photo) => photo.id);
    expect(ids(detail({ editionCover }))).toEqual(["edition-cover"]);
    expect(ids(detail({ workCover }))).toEqual(["work-cover"]);
    expect(ids(detail({ editionCover, workCover }))).toEqual(["edition-cover"]);
  });

  it("什么图都没有时是空的", () => {
    expect(galleryImages(free())).toEqual([]);
  });
});

describe("贴到聊天软件里的预览卡片", () => {
  const token = "t".repeat(43);

  // 图片存的都是 WebP，聊天软件多半只认 JPEG、PNG：卡片上的图要的是接口现转的那一档 JPEG，地址带着令牌
  it("相册的第一张当图，要的是现转的 JPEG", () => {
    expect(previewImage(detail({ photos: [image("photo-1", { itemId: "item-1" })] }), token)).toEqual({
      path: `/media/photo-1?size=preview&share=${token}`,
      type: "image/jpeg",
      width: 600,
      height: 800,
    });
  });

  it("没有照片时是封面的；以前存的 JPEG 原图也一样，不再给原图", () => {
    const cover = image("cover", { editionId: "edition-1", width: 3000, height: 2000 });
    expect(previewImage(detail({ editionCover: cover }), token)).toEqual({
      path: `/media/cover?size=preview&share=${token}`,
      type: "image/jpeg",
      // 中图的尺寸：长边缩到 1280
      width: 1280,
      height: 853,
    });
  });

  it("没有图就没有", () => {
    expect(previewImage(free(), token)).toBeNull();
  });

  it("一句说明：作品的别名和所在的类别；自由添加的是一句通用的话", () => {
    expect(itemSummary(detail())).toBe("The Three-Body Problem · 书籍");
    expect(itemSummary(free())).toBe("小物盒里的一件藏品");
  });
});
