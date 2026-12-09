import { describe, expect, it } from "vitest";
import { sharedImageAllowed } from "./model.ts";
import type { Share, SharedImage } from "./types.ts";

// 甲分享出去的一件藏品：挂在自己填的版本 E 上，版本挂在作品 W 下
const share: Share = { itemId: "item-a", spaceId: "space-a", editionId: "edition-a", workId: "work-w" };

// 一张照片。挂在版本上的封面不是哪件藏品的
const photo = (itemId: string | null): SharedImage => ({
  itemId,
  editionId: null,
  editionWorkId: null,
  editionOwnerId: null,
});

// 一个版本的封面：挂在哪个作品下、归哪个空间（目录里的不归任何空间）
const cover = (editionWorkId: string | null, editionOwnerId: string | null): SharedImage => ({
  itemId: null,
  editionId: "some-edition",
  editionWorkId,
  editionOwnerId,
});

describe("带着分享令牌来取图，给不给", () => {
  it("这件藏品自己的照片给", () => {
    expect(sharedImageAllowed(photo("item-a"), share)).toBe(true);
  });

  it("别的藏品的照片不给，主人自己的别的藏品也不给", () => {
    expect(sharedImageAllowed(photo("item-b"), share)).toBe(false);
    expect(sharedImageAllowed(photo(null), share)).toBe(false);
  });

  it("挂在这个作品下的版本封面给：目录里的，和主人自己填的", () => {
    expect(sharedImageAllowed(cover("work-w", null), share)).toBe(true);
    expect(sharedImageAllowed(cover("work-w", "space-a"), share)).toBe(true);
  });

  it("别的作品名下的不给；同一个作品在别人空间里填的版本也不给", () => {
    expect(sharedImageAllowed(cover("work-x", null), share)).toBe(false);
    expect(sharedImageAllowed(cover("work-x", "space-a"), share)).toBe(false);
    expect(sharedImageAllowed(cover("work-w", "space-b"), share)).toBe(false);
    expect(sharedImageAllowed(cover(null, null), share)).toBe(false);
  });

  it("藏品没有挂在作品下（自由添加的）时只给照片", () => {
    const free: Share = { itemId: "item-free", spaceId: "space-a", editionId: null, workId: null };
    expect(sharedImageAllowed(cover("work-w", null), free)).toBe(false);
    expect(sharedImageAllowed(photo("item-free"), free)).toBe(true);
  });
});
