import { describe, expect, it } from "vitest";
import type { PhotoDraft } from "./photo-draft";
import { dropPhotoOn, movePhoto, patchPhoto } from "./photo-list";

const photo = (key: string): PhotoDraft => ({
  key,
  name: `${key}.jpg`,
  previewUrl: `blob:${key}`,
  status: "uploading",
});

const keys = (list: PhotoDraft[]) => list.map((entry) => entry.key);

describe("改一张照片的记录", () => {
  it("只改编号对得上的那一张，别的不动", () => {
    const list = [photo("a"), photo("b")];
    const next = patchPhoto(list, "b", { status: "done", mediaId: "m1" });
    expect(next[1]).toMatchObject({ key: "b", status: "done", mediaId: "m1" });
    expect(next[0]).toBe(list[0]);
    expect(list[1].status).toBe("uploading");
  });
});

describe("照片往前或者往后挪一位", () => {
  it("换了位置，别的不动", () => {
    const list = ["a", "b", "c"].map(photo);
    expect(keys(movePhoto(list, "c", -1))).toEqual(["a", "c", "b"]);
    expect(keys(movePhoto(list, "a", 1))).toEqual(["b", "a", "c"]);
    expect(keys(list)).toEqual(["a", "b", "c"]);
  });

  it("已经在头上或者尾上，挪不了：原样交回去", () => {
    const list = ["a", "b"].map(photo);
    expect(movePhoto(list, "a", -1)).toBe(list);
    expect(movePhoto(list, "b", 1)).toBe(list);
    expect(movePhoto(list, "zz", 1)).toBe(list);
  });
});

describe("把拖着的一张放到另一张的位置上", () => {
  it("从前往后放、从后往前放都对", () => {
    const list = ["a", "b", "c", "d"].map(photo);
    expect(keys(dropPhotoOn(list, "a", "c"))).toEqual(["b", "c", "a", "d"]);
    expect(keys(dropPhotoOn(list, "d", "b"))).toEqual(["a", "d", "b", "c"]);
  });

  it("放在自己身上，或者有一张不在列表里，不动：原样交回去", () => {
    const list = ["a", "b"].map(photo);
    expect(dropPhotoOn(list, "a", "a")).toBe(list);
    expect(dropPhotoOn(list, "zz", "a")).toBe(list);
    expect(dropPhotoOn(list, "a", "zz")).toBe(list);
  });
});
